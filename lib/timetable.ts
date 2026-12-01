import { unstable_cache } from 'next/cache';

import timetableData from '@/json/timetable.json';
import { getDb, isFirestoreConfigured, seedFallbackAllowed } from '@/lib/firebase-admin';
import { DEFAULT_STAGE_NAMES, MAX_GUIDED_STARTS, MAX_STAGE_NAME, STAGE_TRACKS, type StageNames } from '@/lib/timetable-constants';
import type { SpeakerEntry } from '@/components/speakers/speaker-tile';
import { getSpeakerData, isLive, OFFSET_TIME_PATTERN, toEntry, type SpeakerData, type SpeakerRecord } from '@/lib/speakers';

/**
 * The conference timetable (the grid on /agenda).
 *
 * Source of truth: the Firestore `timetable` collection. json/timetable.json is seed data only, read at
 * runtime just on a developer machine without credentials (`seedFallbackAllowed`). When Firestore is
 * configured but fails or is empty, nothing is shown. Cached like the speakers: 1 h TTL, tag
 * `TIMETABLE_CACHE_TAG`, so whatever writes the collection must call `updateTag(TIMETABLE_CACHE_TAG)`.
 *
 * Embargo: an item names its presenter in `speakerName`. When that matches a speaker record, the item is only
 * shown while that speaker is live (`isLive()`), so unpublishing a speaker also hides them here. A session
 * slot that is not visible is shown as "To be announced" with no title or presenter; other items (breaks,
 * tasks) that are not visible are omitted. Only `getPublicTimetable()` is safe to expose.
 */

export const TRACKS = ['talks', 'workshops', 'builders'] as const;
export const ITEM_KINDS = ['session', 'break', 'general'] as const;

export type Track = 'all' | (typeof TRACKS)[number];
export type ItemKind = (typeof ITEM_KINDS)[number];

export type TimetableRecord = {
    /** Document id, e.g. "1015-talks". */
    id: string;
    /** Column the item sits in; "all" spans every column (breaks, opening). */
    track: Track;
    kind: ItemKind;
    /** ISO 8601 with an offset, e.g. 2026-12-05T10:15:00+01:00. */
    startTime: string;
    endTime: string;
    /** Required unless `speakerName` links to a speaker (then their talk title is used). */
    title?: string;
    description?: string;
    /** Display name of the presenter; matched case-insensitively against speaker records. */
    speakerName?: string;
    /**
     * For an item people can join at several points ("start at any of the three slots, stay as long as you like"):
     * the times of the guided starts, ISO 8601 with an offset, each inside [startTime, endTime). Shown on the card.
     */
    guidedStarts?: string[];
    isPublishable: boolean;
    order?: number;
};

export type PublicTimetableItem = {
    id: string;
    track: Track;
    kind: ItemKind;
    startTime: string;
    endTime: string;
    title: string;
    description?: string;
    presenter?: { name: string; role?: string };
    /** Times of the guided starts, in order. Only set on a shown item (a "To be announced" slot never carries details). */
    guidedStarts?: string[];
    /** Full public profile (photo, bio, talk) for the details modal. Only set when the item links to a live speaker. */
    speaker?: SpeakerEntry;
    /** True for a session slot whose content is not public yet. */
    tba: boolean;
};

export const TIMETABLE_CACHE_TAG = 'timetable';
const CACHE_SECONDS = 60 * 60;

/** Problems with one record (empty when valid). Shared by the JSON snapshot and Firestore documents. */
export function validateTimetableRecord(data: Record<string, unknown>): string[] {
    const problems: string[] = [];
    const text = (key: string) => (typeof data[key] === 'string' ? (data[key] as string).trim() : '');

    if (!(TRACKS as readonly string[]).concat('all').includes(data.track as string)) problems.push('track must be all, talks, workshops or builders');
    if (!(ITEM_KINDS as readonly string[]).includes(data.kind as string)) problems.push('kind must be session, break or general');
    if (typeof data.isPublishable !== 'boolean') problems.push('isPublishable must be a boolean');
    for (const key of ['title', 'description', 'speakerName']) {
        if (data[key] !== undefined && typeof data[key] !== 'string') problems.push(`${key} must be a string`);
    }
    if (!text('title') && !text('speakerName')) problems.push('needs a title or a speakerName');

    const times = (['startTime', 'endTime'] as const).map((key) => {
        const value = data[key];
        const valid = typeof value === 'string' && OFFSET_TIME_PATTERN.test(value) && !Number.isNaN(Date.parse(value));
        if (!valid) problems.push(`${key} must be ISO 8601 with an offset, e.g. 2026-12-05T10:15:00+01:00`);
        return valid ? Date.parse(value as string) : NaN;
    });
    if (times.every((time) => !Number.isNaN(time)) && times[1] <= times[0]) problems.push('endTime must be after startTime');

    if (data.guidedStarts !== undefined) {
        const list = data.guidedStarts;
        const parsed = Array.isArray(list)
            ? list.map((value) => (typeof value === 'string' && OFFSET_TIME_PATTERN.test(value) ? Date.parse(value) : NaN))
            : [];
        if (!Array.isArray(list) || list.length > MAX_GUIDED_STARTS || parsed.some((time) => Number.isNaN(time))) {
            problems.push(`guidedStarts must be a list of up to ${MAX_GUIDED_STARTS} times (ISO 8601 with an offset)`);
        } else {
            if (new Set(parsed).size !== parsed.length) problems.push('guidedStarts must not repeat a time');
            if (times.every((time) => !Number.isNaN(time)) && parsed.some((time) => time < times[0] || time >= times[1])) {
                problems.push('guidedStarts must fall between startTime and endTime');
            }
        }
    }

    return problems;
}

function assertSnapshotValid(records: TimetableRecord[]) {
    const problems: string[] = [];
    const ids = new Set<string>();
    for (const record of records) {
        if (ids.has(record.id)) problems.push(`duplicate id "${record.id}"`);
        ids.add(record.id);
        problems.push(...validateTimetableRecord(record as unknown as Record<string, unknown>).map((problem) => `"${record.id}": ${problem}`));
    }
    if (problems.length > 0) throw new Error(`Invalid timetable.json seed:\n - ${problems.join('\n - ')}`);
}

const timetableSeed = timetableData.items as TimetableRecord[];
assertSnapshotValid(timetableSeed);

const loadTimetableFromFirestore = unstable_cache(
    async (): Promise<TimetableRecord[]> => {
        const snapshot = await getDb().collection('timetable').get();
        const orderOf = (data: Record<string, unknown>) => (typeof data.order === 'number' ? data.order : Infinity);

        return snapshot.docs
            .sort((a, b) => orderOf(a.data()) - orderOf(b.data()) || a.id.localeCompare(b.id))
            .flatMap((doc) => {
                const data = doc.data();
                const problems = validateTimetableRecord(data);
                if (problems.length > 0) {
                    // Dropped = hidden, so a broken document fails closed instead of crashing the page.
                    console.error(`Firestore timetable/${doc.id} ignored: ${problems.join('; ')}`);
                    return [];
                }
                return [{ ...data, id: doc.id } as TimetableRecord];
            });
    },
    ['timetable-from-firestore'],
    { tags: [TIMETABLE_CACHE_TAG], revalidate: CACHE_SECONDS }
);

/** All timetable records, including hidden ones. Never expose these directly. */
export async function getTimetableRecords(): Promise<TimetableRecord[]> {
    if (!isFirestoreConfigured()) {
        if (seedFallbackAllowed()) return timetableSeed;
        console.error('Firestore is not configured (set FIREBASE_SERVICE_ACCOUNT); showing no timetable.');
        return [];
    }

    try {
        return await loadTimetableFromFirestore();
    } catch (error) {
        // Fail closed: an old snapshot could reveal a session or speaker that was unpublished.
        console.error('Firestore timetable read failed; showing no timetable:', error);
        return [];
    }
}

const TRACK_RANK: Record<Track, number> = { all: 0, talks: 1, workshops: 2, builders: 3 };

export type ItemOutcome = 'shown' | 'tba' | 'omitted';

/**
 * What visitors get for one record: the item itself, a "To be announced" slot, or nothing. The single place
 * the embargo rule for the timetable lives, used by the public grid, the Sessions API and the admin list so they
 * cannot drift. `speaker` is the speaker record the item's `speakerName` matches, if any. `unverifiable` is true
 * when the name could belong to a speaker we could not read (see `speakerLookup`): such an item stays hidden.
 */
export function itemOutcome(
    record: TimetableRecord,
    speaker: SpeakerRecord | undefined,
    now: Date = new Date(),
    unverifiable = false
): ItemOutcome {
    if (record.isPublishable && !unverifiable && (!speaker || isLive(speaker, now))) return 'shown';
    return record.kind === 'session' ? 'tba' : 'omitted';
}

/** Looks up the speaker record an item points at (case-insensitive name match). */
export function speakerMap(speakers: SpeakerRecord[]): (name: string | undefined) => SpeakerRecord | undefined {
    const byName = new Map(speakers.map((speaker) => [speaker.speakerName.toLowerCase(), speaker]));
    return (name) => (name ? byName.get(name.toLowerCase()) : undefined);
}

/**
 * Resolves an item's presenter against the loaded speakers. `find` gives the record. `unverifiable(name)` is true
 * when the name must not be shown because it might belong to an embargoed speaker we could not read: the speaker
 * read failed altogether, or a document with that name was dropped as malformed. A name that matches nothing
 * in healthy data is a plain free-text presenter (people without a speaker record) and is fine to show.
 */
export function speakerLookup(data: SpeakerData) {
    const find = speakerMap(data.records);
    const withheld = new Set(data.withheld);
    return {
        find,
        unverifiable: (name: string | undefined): boolean => {
            const trimmed = name?.trim();
            return Boolean(trimmed) && !find(trimmed) && (data.unavailable || withheld.has(trimmed!.toLowerCase()));
        },
    };
}

/** The guided starts in time order, or undefined when there are none. */
export function sortedStarts(starts: string[] | undefined): string[] | undefined {
    return starts && starts.length > 0 ? [...starts].sort((a, b) => Date.parse(a) - Date.parse(b)) : undefined;
}

/** Pure core of getPublicTimetable(), exported for tests. See the embargo note at the top of this file. */
export function buildPublicTimetable(
    records: TimetableRecord[],
    speakers: SpeakerData,
    now: Date = new Date()
): PublicTimetableItem[] {
    const lookup = speakerLookup(speakers);

    const items: PublicTimetableItem[] = [];
    for (const record of records) {
        const speaker = lookup.find(record.speakerName);
        const outcome = itemOutcome(record, speaker, now, lookup.unverifiable(record.speakerName));
        const base = { id: record.id, track: record.track, kind: record.kind, startTime: record.startTime, endTime: record.endTime };

        if (outcome === 'shown') {
            items.push({
                ...base,
                title: record.title?.trim() || speaker?.name || record.speakerName?.trim() || '',
                description: record.description?.trim() || undefined,
                presenter: record.speakerName
                    ? { name: speaker?.speakerName ?? record.speakerName, role: speaker?.speakerInfo }
                    : undefined,
                guidedStarts: sortedStarts(record.guidedStarts),
                // `speaker` exists only here, so a hidden or unpublished speaker never reaches the page.
                speaker: speaker ? toEntry(speaker) : undefined,
                tba: false,
            });
        } else if (outcome === 'tba') {
            items.push({ ...base, title: 'To be announced', tba: true });
        }
    }

    return items.sort(
        (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime) || TRACK_RANK[a.track] - TRACK_RANK[b.track]
    );
}

const loadStageNamesFromFirestore = unstable_cache(
    async (): Promise<StageNames> => {
        const doc = await getDb().collection('settings').doc('timetable').get();
        return parseStageNames(doc.data()?.stageNames);
    },
    ['timetable-stage-names'],
    { tags: [TIMETABLE_CACHE_TAG], revalidate: CACHE_SECONDS }
);

/** Fills gaps with the defaults, so a missing or half-filled document still gives three usable names. */
export function parseStageNames(value: unknown): StageNames {
    const raw = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
    const names = { ...DEFAULT_STAGE_NAMES };
    for (const track of STAGE_TRACKS) {
        const name = typeof raw[track] === 'string' ? (raw[track] as string).trim() : '';
        if (name && name.length <= MAX_STAGE_NAME) names[track] = name;
    }
    return names;
}

/** The column headings of /agenda. Not embargoed, so a read failure just means the defaults. */
export async function getStageNames(): Promise<StageNames> {
    if (!isFirestoreConfigured()) return DEFAULT_STAGE_NAMES;
    try {
        return await loadStageNamesFromFirestore();
    } catch (error) {
        console.error('Firestore stage names read failed; using the defaults:', error);
        return DEFAULT_STAGE_NAMES;
    }
}

/** What visitors may see right now, in time order. */
export async function getPublicTimetable(now: Date = new Date()): Promise<PublicTimetableItem[]> {
    const [records, speakers] = await Promise.all([getTimetableRecords(), getSpeakerData()]);
    return buildPublicTimetable(records, speakers, now);
}
