'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { FieldValue } from 'firebase-admin/firestore';

import { AdminError, guard, type ActionResult } from '@/lib/admin-auth';
import { getDb } from '@/lib/firebase-admin';
import { MAX_STAGE_NAME, STAGE_TRACKS, type StageNames } from '@/lib/timetable-constants';
import { buildSpeakerData, isLive } from '@/lib/speakers';
import {
    itemOutcome,
    parseStageNames,
    speakerLookup,
    TIMETABLE_CACHE_TAG,
    validateTimetableRecord,
    type ItemKind,
    type ItemOutcome,
    type TimetableRecord,
    type Track,
} from '@/lib/timetable';

/** Timetable actions. Auth (ID token + ADMIN_EMAILS allowlist) lives in lib/admin-auth.ts and runs in every action. */

/** How the presenter named on an item relates to the speaker records. */
export type PresenterStatus = 'none' | 'live' | 'not-live' | 'no-record';

export type AdminTimetableItem = {
    id: string;
    track: Track;
    kind: ItemKind;
    startTime: string;
    endTime: string;
    title?: string;
    description?: string;
    speakerName?: string;
    isPublishable: boolean;
    /** What visitors get for this item right now. */
    outcome: ItemOutcome;
    presenter: PresenterStatus;
    /** Ids of items that overlap this one in the same column (or in every column, for full-width items). */
    overlaps: string[];
};

export type TimetableAdminData = {
    items: AdminTimetableItem[];
    /** Column headings of /agenda. */
    stageNames: StageNames;
    /** Documents the site ignores because they are malformed (fixable only in the Firebase console). */
    invalid: { id: string; problems: string[] }[];
};

export type TimetablePatch = {
    isPublishable?: boolean;
    /** The column: one of the three stages, or "all" for full width. */
    track?: Track;
    /** ISO 8601 with offset. */
    startTime?: string;
    endTime?: string;
    /** Empty or null clears it. */
    title?: string | null;
    description?: string | null;
    speakerName?: string | null;
};

const TRACK_RANK: Record<string, number> = { all: 0, talks: 1, workshops: 2, builders: 3 };
const MAX_TITLE = 200;
const MAX_DESCRIPTION = 500;
const MAX_SPEAKER_NAME = 80;

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

/** Reads both collections fresh (not through the public cache) and works out what each item shows. */
async function loadAdminData(now: Date = new Date()): Promise<TimetableAdminData> {
    const db = getDb();
    const [timetable, speakerDocs, settings] = await Promise.all([
        db.collection('timetable').get(),
        db.collection('speakers').get(),
        db.collection('settings').doc('timetable').get(),
    ]);

    // Parsed exactly like the public site does, so the admin list and /agenda cannot disagree about a speaker
    // (a malformed speaker document is hidden everywhere, and so is anything that names it).
    const lookup = speakerLookup(buildSpeakerData(speakerDocs.docs.map((doc) => ({ id: doc.id, data: doc.data() }))));

    const records: TimetableRecord[] = [];
    const invalid: TimetableAdminData['invalid'] = [];
    for (const doc of timetable.docs) {
        const data = doc.data();
        const problems = validateTimetableRecord(data);
        if (problems.length > 0) invalid.push({ id: doc.id, problems });
        else records.push({ ...data, id: doc.id } as TimetableRecord);
    }

    const span = (record: TimetableRecord) => [Date.parse(record.startTime), Date.parse(record.endTime)] as const;
    const overlap = (a: TimetableRecord, b: TimetableRecord) => {
        if (a.id === b.id) return false;
        if (a.track !== 'all' && b.track !== 'all' && a.track !== b.track) return false;
        const [aStart, aEnd] = span(a);
        const [bStart, bEnd] = span(b);
        return aStart < bEnd && bStart < aEnd;
    };

    const items = records
        .map((record): AdminTimetableItem => {
            const speaker = lookup.find(record.speakerName);
            const unverifiable = lookup.unverifiable(record.speakerName);
            let presenter: PresenterStatus = 'none';
            if (record.speakerName) presenter = speaker ? (isLive(speaker, now) ? 'live' : 'not-live') : unverifiable ? 'not-live' : 'no-record';

            return {
                id: record.id,
                track: record.track,
                kind: record.kind,
                startTime: record.startTime,
                endTime: record.endTime,
                title: str(record.title),
                description: str(record.description),
                speakerName: str(record.speakerName),
                isPublishable: record.isPublishable,
                outcome: itemOutcome(record, speaker, now, unverifiable),
                presenter,
                overlaps: records.filter((other) => overlap(record, other)).map((other) => other.id),
            };
        })
        .sort(
            (a, b) =>
                Date.parse(a.startTime) - Date.parse(b.startTime) ||
                TRACK_RANK[a.track] - TRACK_RANK[b.track] ||
                a.id.localeCompare(b.id)
        );

    return { items, stageNames: parseStageNames(settings.data()?.stageNames), invalid };
}

export async function listTimetable(idToken: string): Promise<ActionResult<TimetableAdminData>> {
    return guard(idToken, () => loadAdminData());
}

/** "endTime must be after startTime" -> "End time must be after start time." */
function friendly(problem: string): string {
    const text = problem
        .replace(/startTime/g, 'start time')
        .replace(/endTime/g, 'end time')
        .replace(/ISO 8601 with an offset, e\.g\. \S+/, 'a valid time');
    return text.charAt(0).toUpperCase() + text.slice(1) + '.';
}

/** Optional text field: trims, treats empty/null as "remove", rejects non-strings and over-long values. */
function optionalText(value: unknown, label: string, max: number): string | null | undefined {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (typeof value !== 'string') throw new AdminError(`${label} must be text.`);
    const trimmed = value.trim();
    if (trimmed.length > max) throw new AdminError(`${label} is too long (max ${max} characters).`);
    return trimmed === '' ? null : trimmed;
}

/**
 * Changes one timetable item: publish switch, times, title, description, presenter name. The merged record
 * must still be valid (end after start, needs a title or presenter) or nothing is written. Overlaps are
 * allowed (moving a block passes through overlapping states) and flagged in the returned list instead.
 */
export async function updateTimetableItem(
    idToken: string,
    id: string,
    patch: TimetablePatch
): Promise<ActionResult<TimetableAdminData>> {
    return guard(idToken, async () => {
        if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) throw new AdminError('Invalid item.');
        if (typeof patch !== 'object' || patch === null) throw new AdminError('Invalid change.');

        const allowed = ['isPublishable', 'track', 'startTime', 'endTime', 'title', 'description', 'speakerName'];
        const unknownKey = Object.keys(patch).find((key) => !allowed.includes(key));
        if (unknownKey) throw new AdminError(`Cannot change "${unknownKey}".`);

        if (patch.isPublishable !== undefined && typeof patch.isPublishable !== 'boolean') {
            throw new AdminError('Published must be on or off.');
        }
        for (const key of ['startTime', 'endTime'] as const) {
            if (patch[key] !== undefined && typeof patch[key] !== 'string') throw new AdminError(`${key} must be a time.`);
        }

        const changes: Record<string, string | boolean | null> = {};
        if (patch.isPublishable !== undefined) changes.isPublishable = patch.isPublishable;
        if (patch.track !== undefined) {
            if (typeof patch.track !== 'string' || !['all', ...STAGE_TRACKS].includes(patch.track)) throw new AdminError('Choose a stage.');
            changes.track = patch.track;
        }
        if (patch.startTime !== undefined) changes.startTime = patch.startTime;
        if (patch.endTime !== undefined) changes.endTime = patch.endTime;
        const title = optionalText(patch.title, 'Title', MAX_TITLE);
        const description = optionalText(patch.description, 'Description', MAX_DESCRIPTION);
        const speakerName = optionalText(patch.speakerName, 'Presenter', MAX_SPEAKER_NAME);
        if (title !== undefined) changes.title = title;
        if (description !== undefined) changes.description = description;
        if (speakerName !== undefined) changes.speakerName = speakerName;
        if (Object.keys(changes).length === 0) throw new AdminError('Nothing to change.');

        const ref = getDb().collection('timetable').doc(id);
        const existing = await ref.get();
        if (!existing.exists) throw new AdminError('Item not found.');

        const merged: Record<string, unknown> = { ...existing.data() };
        const update: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(changes)) {
            if (value === null) {
                delete merged[key];
                update[key] = FieldValue.delete();
            } else {
                merged[key] = value;
                update[key] = value;
            }
        }

        const problems = validateTimetableRecord(merged);
        if (problems.length > 0) throw new AdminError(friendly(problems[0]));

        await ref.update(update);

        // Expire the cached Firestore read right away, then rebuild the page.
        updateTag(TIMETABLE_CACHE_TAG);
        revalidatePath('/agenda');

        return loadAdminData();
    });
}

/** Renames the three columns of /agenda. Every name is required (the defaults live in lib/timetable-constants.ts). */
export async function updateStageNames(idToken: string, names: StageNames): Promise<ActionResult<TimetableAdminData>> {
    return guard(idToken, async () => {
        if (typeof names !== 'object' || names === null) throw new AdminError('Invalid names.');

        const clean = {} as StageNames;
        for (const track of STAGE_TRACKS) {
            const value = (names as Record<string, unknown>)[track];
            const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
            if (!name) throw new AdminError('Every stage needs a name.');
            if (name.length > MAX_STAGE_NAME) throw new AdminError(`Stage names can be at most ${MAX_STAGE_NAME} characters.`);
            clean[track] = name;
        }

        await getDb().collection('settings').doc('timetable').set({ stageNames: clean }, { merge: true });

        updateTag(TIMETABLE_CACHE_TAG);
        revalidatePath('/agenda');

        return loadAdminData();
    });
}
