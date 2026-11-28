import speakersData from '@/json/speakers.json';
import type { SpeakerEntry } from '@/components/speakers/speaker-tile';
import { MAX_FEATURED } from '@/lib/speaker-constants';

/**
 * Current-edition speaker data and visibility.
 *
 * `getSpeakerRecords()` is the single place that loads speaker records (today: json/speakers.json;
 * the planned Firestore source replaces its body). Everything public (pages, Sessions API) must go
 * through `isLive()` so the embargo rules live here and nowhere else.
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

const OFFSET_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/;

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

/** All speaker records, including embargoed ones. Never expose these directly. */
export async function getSpeakerRecords(): Promise<SpeakerRecord[]> {
    return speakersData.speakers as SpeakerRecord[];
}

/** The JSON snapshot, for build-time validation in lib/sessions.ts. */
export const speakerSnapshot = speakersData.speakers as SpeakerRecord[];

// Only the fields the UI needs, so schedule/embargo metadata never reaches the client bundle.
function toEntry(speaker: SpeakerRecord): SpeakerEntry {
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
