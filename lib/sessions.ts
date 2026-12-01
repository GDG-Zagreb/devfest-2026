import { siteConfig } from '@/config/site';
import { getSpeakerData, type SpeakerData, type SpeakerRecord } from '@/lib/speakers';
import { getStageNames, getTimetableRecords, itemOutcome, sortedStarts, speakerLookup, type TimetableRecord } from '@/lib/timetable';
import { CONFERENCE_DATE, type StageNames } from '@/lib/timetable-constants';

/**
 * Conference Sessions API data layer (public, read-only, used by the builder track).
 *
 * There is no separate sessions file: the sessions ARE the `session` items of the agenda that organizers edit in
 * /admin (Firestore `timetable` collection), joined with the speakers (Firestore `speakers`). Everything public
 * goes through `getPublishedSessions()` / `getPublishedSession()`, and whether an item is visible is decided by
 * `itemOutcome()` in lib/timetable.ts, the same rule as the /agenda page, so the API can never show what the page
 * hides.
 *
 *  - id: the agenda item's document id (e.g. "1015-talks"). It is fixed when the item is created: editing the times,
 *    stage or text never changes it. Never delete and re-create an item that participants may have rated.
 *  - room: the item's stage (column) name as set in /admin.
 *  - type: from the linked speaker's type (Talk / Workshop / Pitch); without a speaker record from the stage
 *    (Workshops column = workshop, anything else = talk).
 *  - title / description: the item's own text, else the linked speaker's talk title / description.
 *  - guidedStarts: for a session people can join at several points (a workshop with a guided start at each slot,
 *    open end), the start times in order; always a list, empty when the session has a single start.
 *  - presenters: the item's presenter; a speaker record gives company and photo, a free-text name gives only the name.
 *  - Only published `session` items sitting in a stage column appear. A session whose speaker is not live (or whose
 *    speaker data could not be read) is hidden, not shown as "to be announced": the API has no placeholders.
 *
 * Nothing here throws on bad data. Malformed Firestore documents are dropped upstream, and when Firestore is down the
 * API returns an empty list rather than an error (and never a stale snapshot).
 */

export const SESSION_TYPES = ['talk', 'workshop', 'pitch'] as const;
export type SessionType = (typeof SESSION_TYPES)[number];

// Photos can be relative paths (/public) or uploaded ones, so the API needs absolute URLs.
const PUBLIC_BASE_URL = siteConfig.url;

export type Presenter = {
    name: string;
    company: string | null;
    photoUrl: string | null;
};

export type Session = {
    id: string;
    type: SessionType;
    title: string;
    description: string;
    room: string;
    startTime: string;
    endTime: string;
    /** Times of the guided starts (ISO 8601 with offset), in order. Empty when there is just the one start. */
    guidedStarts: string[];
    presenters: Presenter[];
};

export type EventInfo = {
    name: string;
    date: string;
    timezone: string;
};

const EVENT: EventInfo = {
    name: 'GDG DevFest Croatia 2026',
    date: CONFERENCE_DATE,
    timezone: 'Europe/Zagreb',
};

const TYPE_BY_SPEAKER_TYPE: Record<string, SessionType> = { Talk: 'talk', Workshop: 'workshop', Pitch: 'pitch' };

function sessionType(record: TimetableRecord, speaker: SpeakerRecord | undefined): SessionType {
    return (speaker && TYPE_BY_SPEAKER_TYPE[speaker.type]) || (record.track === 'workshops' ? 'workshop' : 'talk');
}

function toPresenter(speaker: SpeakerRecord): Presenter {
    return {
        name: speaker.speakerName,
        company: speaker.company?.trim() || null,
        photoUrl: speaker.imgSrc ? new URL(speaker.imgSrc, PUBLIC_BASE_URL).href : null,
    };
}

const byStartThenId = (a: Session, b: Session) =>
    Date.parse(a.startTime) - Date.parse(b.startTime) || a.id.localeCompare(b.id);

/** Pure core of the public API, exported for tests. See the rules at the top of this file. */
export function buildPublishedSessions(
    records: TimetableRecord[],
    speakers: SpeakerData,
    stageNames: StageNames,
    now: Date = new Date()
): Session[] {
    const lookup = speakerLookup(speakers);

    const sessions: Session[] = [];
    for (const record of records) {
        // Breaks and general items are not sessions; a session needs a stage column to have a room.
        if (record.kind !== 'session' || record.track === 'all') continue;

        const speaker = lookup.find(record.speakerName);
        if (itemOutcome(record, speaker, now, lookup.unverifiable(record.speakerName)) !== 'shown') continue;

        const presenterName = record.speakerName?.trim();
        sessions.push({
            id: record.id,
            type: sessionType(record, speaker),
            title: record.title?.trim() || speaker?.name || presenterName || '',
            description: record.description?.trim() || speaker?.info || '',
            room: stageNames[record.track],
            startTime: record.startTime,
            endTime: record.endTime,
            guidedStarts: sortedStarts(record.guidedStarts) ?? [],
            presenters: speaker ? [toPresenter(speaker)] : presenterName ? [{ name: presenterName, company: null, photoUrl: null }] : [],
        });
    }
    return sessions.sort(byStartThenId);
}

async function loadPublishedSessions(now: Date): Promise<Session[]> {
    const [records, speakers, stageNames] = await Promise.all([getTimetableRecords(), getSpeakerData(), getStageNames()]);
    return buildPublishedSessions(records, speakers, stageNames, now);
}

export function getEvent(): EventInfo {
    return EVENT;
}

/** Publicly visible sessions in chronological order, optionally limited to one type. */
export async function getPublishedSessions(type?: SessionType, now: Date = new Date()): Promise<Session[]> {
    const sessions = await loadPublishedSessions(now);
    return type ? sessions.filter((session) => session.type === type) : sessions;
}

/** A single publicly visible session. Unknown, embargoed and hidden ids all return undefined. */
export async function getPublishedSession(id: string, now: Date = new Date()): Promise<Session | undefined> {
    return (await loadPublishedSessions(now)).find((session) => session.id === id);
}

export function isSessionType(value: string): value is SessionType {
    return (SESSION_TYPES as readonly string[]).includes(value);
}
