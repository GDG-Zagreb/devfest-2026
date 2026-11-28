import { unstable_cache } from 'next/cache';

import speakersData from '@/json/speakers.json';
import { getDb, isFirestoreConfigured, seedFallbackAllowed } from '@/lib/firebase-admin';
import type { SpeakerEntry } from '@/components/speakers/speaker-tile';
import { MAX_FEATURED } from '@/lib/speaker-constants';

/**
 * Current-edition speaker data and visibility.
 *
 * `getSpeakerData()` is the single place that loads speaker records (`getSpeakerRecords()` is its records only). Firestore (the `speakers`
 * collection) is the source of truth; json/speakers.json is seed data only and is read at runtime just on a
 * developer machine without credentials (see `seedFallbackAllowed`). When Firestore is configured but fails,
 * nobody is shown. Everything public (pages, Sessions API) must go through `isLive()` so the embargo
 * rules live here and nowhere else.
 *
 * Firestore reads are cached (tag `SPEAKERS_CACHE_TAG`, 1 h TTL) because the free Spark plan allows
 * 50K reads/day. Whatever changes Firestore data must call `revalidateTag(SPEAKERS_CACHE_TAG)`.
 * Edits to json/speakers.json never show up once Firestore is configured; change speakers in /admin.
 *
 * Visibility:
 *  - `isPublishable` is the manual switch. `false` hides the speaker always (embargo / kill switch).
 *  - `publishAt` (optional ISO 8601 with offset) keeps a publishable speaker hidden until that moment.
 *  - `unpublishAt` (optional) hides the speaker again from that moment on.
 *  To schedule a reveal: set `isPublishable: true` plus a future `publishAt`.
 */

export type SpeakerRecord = {
    type: string;
    speakerName: string;
    speakerInfo: string;
    company?: string;
    name: string;
    info: string;
    bio?: string;
    imgSrc: string;
    isFeatured: boolean;
    isPublishable: boolean;
    publishAt?: string;
    unpublishAt?: string;
};

export const OFFSET_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;

/** Returns a list of problems with the optional schedule fields of one speaker (empty when fine). */
export function validateSchedule(speaker: SpeakerRecord): string[] {
    const problems: string[] = [];
    const where = `speaker "${speaker.speakerName}"`;

    for (const field of ['publishAt', 'unpublishAt'] as const) {
        const value = speaker[field];
        if (value !== undefined && (!OFFSET_TIME_PATTERN.test(value) || Number.isNaN(Date.parse(value)))) {
            problems.push(`${where}: ${field} must be ISO 8601 with an offset, e.g. 2026-12-01T09:00:00+01:00`);
        }
    }
    if (
        speaker.publishAt !== undefined &&
        speaker.unpublishAt !== undefined &&
        Date.parse(speaker.unpublishAt) <= Date.parse(speaker.publishAt)
    ) {
        problems.push(`${where}: unpublishAt must be after publishAt`);
    }
    return problems;
}

/** Whether a speaker may be shown publicly at `now`. Invalid dates fail closed (not live). */
export function isLive(speaker: SpeakerRecord, now: Date = new Date()): boolean {
    if (!speaker.isPublishable) return false;

    const time = now.getTime();
    if (speaker.publishAt !== undefined) {
        const start = Date.parse(speaker.publishAt);
        if (Number.isNaN(start) || time < start) return false;
    }
    if (speaker.unpublishAt !== undefined) {
        const end = Date.parse(speaker.unpublishAt);
        if (Number.isNaN(end) || time >= end) return false;
    }
    return true;
}

export const SPEAKERS_CACHE_TAG = 'speakers';
const CACHE_SECONDS = 60 * 60;

const REQUIRED_STRINGS = ['type', 'speakerName', 'speakerInfo', 'name', 'info', 'imgSrc'] as const;
const OPTIONAL_STRINGS = ['company', 'bio', 'publishAt', 'unpublishAt'] as const;

/** Turns a Firestore document into a SpeakerRecord, or returns null (and logs) when it is malformed. */
function parseSpeakerDoc(id: string, data: Record<string, unknown>): SpeakerRecord | null {
    const problems: string[] = [];
    for (const key of REQUIRED_STRINGS) {
        if (typeof data[key] !== 'string' || !(data[key] as string).trim()) problems.push(`${key} must be a non-empty string`);
    }
    for (const key of OPTIONAL_STRINGS) {
        if (data[key] !== undefined && typeof data[key] !== 'string') problems.push(`${key} must be a string`);
    }
    for (const key of ['isFeatured', 'isPublishable'] as const) {
        if (typeof data[key] !== 'boolean') problems.push(`${key} must be a boolean`);
    }

    if (problems.length === 0) {
        problems.push(...validateSchedule(data as unknown as SpeakerRecord));
    }
    if (problems.length > 0) {
        // Dropped = hidden, so a broken document fails closed instead of leaking or crashing the page.
        console.error(`Firestore speakers/${id} ignored: ${problems.join('; ')}`);
        return null;
    }
    return data as unknown as SpeakerRecord;
}

/**
 * Everything the site knows about speakers, including what it could NOT use. The timetable and the Sessions API
 * link a presenter to a speaker by name; "no record with that name" only means "free-text presenter" when the
 * speakers were read properly. If the read failed, or a document with that name was dropped as malformed, the
 * name may belong to an embargoed speaker, so whatever names it has to stay hidden (see `speakerLookup`).
 */
export type SpeakerData = {
    records: SpeakerRecord[];
    /** Lowercased names of documents that exist but were dropped as malformed. */
    withheld: string[];
    /** The speakers could not be read at all (Firestore down, or not configured on Vercel). */
    unavailable: boolean;
};

/** Parses raw speaker documents. Malformed ones are dropped (hidden) and their names remembered in `withheld`. */
export function buildSpeakerData(docs: { id: string; data: Record<string, unknown> }[]): SpeakerData {
    const records: SpeakerRecord[] = [];
    const withheld: string[] = [];
    for (const { id, data } of docs) {
        const record = parseSpeakerDoc(id, data);
        if (record) {
            records.push(record);
        } else {
            const name = typeof data.speakerName === 'string' && data.speakerName.trim() ? data.speakerName.trim() : id;
            withheld.push(name.toLowerCase());
        }
    }
    return { records, withheld, unavailable: false };
}

const UNAVAILABLE: SpeakerData = { records: [], withheld: [], unavailable: true };

const loadSpeakerDataFromFirestore = unstable_cache(
    async (): Promise<SpeakerData> => {
        // Sorted in memory (not orderBy) so a document without `order` still shows up, just last.
        const snapshot = await getDb().collection('speakers').get();
        const orderOf = (data: Record<string, unknown>) => (typeof data.order === 'number' ? data.order : Infinity);
        const docs = snapshot.docs
            .sort((a, b) => orderOf(a.data()) - orderOf(b.data()) || a.id.localeCompare(b.id))
            .map((doc) => ({ id: doc.id, data: doc.data() }));
        return buildSpeakerData(docs);
    },
    ['speaker-data-from-firestore'],
    { tags: [SPEAKERS_CACHE_TAG], revalidate: CACHE_SECONDS }
);

/** Speaker records plus what could not be used. Never expose the records directly. */
export async function getSpeakerData(): Promise<SpeakerData> {
    if (!isFirestoreConfigured()) {
        if (seedFallbackAllowed()) return { records: speakerSeed, withheld: [], unavailable: false };
        console.error('Firestore is not configured (set FIREBASE_SERVICE_ACCOUNT); showing no speakers.');
        return UNAVAILABLE;
    }

    try {
        return await loadSpeakerDataFromFirestore();
    } catch (error) {
        // Outage, quota exhausted, bad credentials: fail closed. An old snapshot could reveal an unpublished speaker.
        console.error('Firestore speakers read failed; showing no speakers:', error);
        return UNAVAILABLE;
    }
}

/** All speaker records, including embargoed ones. Never expose these directly. */
export async function getSpeakerRecords(): Promise<SpeakerRecord[]> {
    return (await getSpeakerData()).records;
}

/** The seed file (not live data): used only on a developer machine without credentials. */
export const speakerSeed = speakersData.speakers as SpeakerRecord[];

// Only the fields the UI needs, so schedule/embargo metadata never reaches the client bundle.
export function toEntry(speaker: SpeakerRecord): SpeakerEntry {
    return {
        type: speaker.type,
        speakerName: speaker.speakerName,
        speakerInfo: speaker.speakerInfo,
        name: speaker.name,
        info: speaker.info,
        imgSrc: speaker.imgSrc,
        bio: speaker.bio,
    };
}

/** Speakers visible right now, in file order. */
export async function getLiveSpeakers(now: Date = new Date()): Promise<SpeakerEntry[]> {
    const records = await getSpeakerRecords();
    return records.filter((speaker) => isLive(speaker, now)).map(toEntry);
}

/** Live speakers that are also featured on the landing page (max MAX_FEATURED, file order). */
export async function getFeaturedSpeakers(now: Date = new Date()): Promise<SpeakerEntry[]> {
    const records = await getSpeakerRecords();
    return records
        .filter((speaker) => speaker.isFeatured && isLive(speaker, now))
        .slice(0, MAX_FEATURED)
        .map(toEntry);
}
