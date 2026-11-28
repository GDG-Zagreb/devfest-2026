import { unstable_cache } from 'next/cache';

import timetableData from '@/json/timetable.json';
import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { getSpeakerRecords, isLive, OFFSET_TIME_PATTERN, type SpeakerRecord } from '@/lib/speakers';

/**
 * The conference timetable (the grid on /agenda).
 *
 * Source: the Firestore `timetable` collection when credentials are configured, otherwise (or when Firestore
 * fails or is empty) the JSON snapshot in json/timetable.json. Cached like the speakers: 1 h TTL, tag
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
    if (problems.length > 0) throw new Error(`Invalid timetable.json:\n - ${problems.join('\n - ')}`);
}

const timetableSnapshot = timetableData.items as TimetableRecord[];
assertSnapshotValid(timetableSnapshot);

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
    if (!isFirestoreConfigured()) return timetableSnapshot;

    try {
        const records = await loadTimetableFromFirestore();
        // An empty collection means "not seeded yet", not "no schedule": keep the site showing the snapshot.
        return records.length > 0 ? records : timetableSnapshot;
    } catch (error) {
        console.error('Firestore timetable read failed, using json/timetable.json fallback:', error);
        return timetableSnapshot;
    }
}

const TRACK_RANK: Record<Track, number> = { all: 0, talks: 1, workshops: 2, builders: 3 };

/** Pure core of getPublicTimetable(), exported for tests. See the embargo note at the top of this file. */
export function buildPublicTimetable(
    records: TimetableRecord[],
    speakers: SpeakerRecord[],
    now: Date = new Date()
): PublicTimetableItem[] {
    const speakersByName = new Map(speakers.map((speaker) => [speaker.speakerName.toLowerCase(), speaker]));

    const items: PublicTimetableItem[] = [];
    for (const record of records) {
        const speaker = record.speakerName ? speakersByName.get(record.speakerName.toLowerCase()) : undefined;
        const visible = record.isPublishable && (!speaker || isLive(speaker, now));
        const base = { id: record.id, track: record.track, kind: record.kind, startTime: record.startTime, endTime: record.endTime };

        if (visible) {
            items.push({
                ...base,
                title: record.title?.trim() || speaker?.name || '',
                description: record.description?.trim() || undefined,
                presenter: record.speakerName
                    ? { name: speaker?.speakerName ?? record.speakerName, role: speaker?.speakerInfo }
                    : undefined,
                tba: false,
            });
        } else if (record.kind === 'session') {
            items.push({ ...base, title: 'To be announced', tba: true });
        }
    }

    return items.sort(
        (a, b) => Date.parse(a.startTime) - Date.parse(b.startTime) || TRACK_RANK[a.track] - TRACK_RANK[b.track]
    );
}

/** What visitors may see right now, in time order. */
export async function getPublicTimetable(now: Date = new Date()): Promise<PublicTimetableItem[]> {
    const [records, speakers] = await Promise.all([getTimetableRecords(), getSpeakerRecords()]);
    return buildPublicTimetable(records, speakers, now);
}
