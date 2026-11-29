import type { SpeakerData, SpeakerRecord } from '@/lib/speakers';
import type { TimetableRecord } from '@/lib/timetable';

/** The moment tests treat as "now": the middle of the conference day (Zagreb time). */
export const NOW = new Date('2026-12-05T12:00:00+01:00');
export const HOUR = 60 * 60 * 1000;
export const iso = (offsetHours: number) => new Date(NOW.getTime() + offsetHours * HOUR).toISOString().replace('.000Z', '+00:00');

export function speaker(overrides: Partial<SpeakerRecord> = {}): SpeakerRecord {
    return {
        type: 'Talk',
        speakerName: 'Ada Lovelace',
        speakerInfo: 'Analyst, Engine Co.',
        company: 'Engine Co.',
        name: 'Notes on the Analytical Engine',
        info: 'A talk about programs.',
        bio: 'First programmer.',
        imgSrc: '/speaker-photos/2026/ada.jpg',
        isFeatured: false,
        isPublishable: true,
        ...overrides,
    };
}

export function item(overrides: Partial<TimetableRecord> = {}): TimetableRecord {
    return {
        id: 'ses-000000000001',
        track: 'talks',
        kind: 'session',
        startTime: '2026-12-05T10:15:00+01:00',
        endTime: '2026-12-05T10:45:00+01:00',
        speakerName: 'Ada Lovelace',
        isPublishable: true,
        ...overrides,
    };
}

/** A timetable item as stored in Firestore: the document id is not part of the data. */
export function itemDoc(overrides: Partial<TimetableRecord> = {}): Omit<TimetableRecord, 'id'> {
    const { id, ...data } = item(overrides);
    void id;
    return data;
}

/** Healthy speaker data: every document was read and used. Override to simulate dropped or unreadable speakers. */
export function speakerData(records: SpeakerRecord[] = [], overrides: Partial<SpeakerData> = {}): SpeakerData {
    return { records, withheld: [], unavailable: false, ...overrides };
}
