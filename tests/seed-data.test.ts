import { describe, expect, it } from 'vitest';

import speakersData from '@/json/speakers.json';
import timetableData from '@/json/timetable.json';
import { isPhotoId, isSessionId } from '@/lib/ids';
import { SPEAKER_TYPES, uploadedPhotoId } from '@/lib/speaker-constants';
import { validateSchedule, type SpeakerRecord } from '@/lib/speakers';
import { validateTimetableRecord } from '@/lib/timetable';

/**
 * The JSON files are seed data (Firestore is the source of truth), but a broken seed would fail the build or seed
 * Firestore with bad documents, so it is worth guarding. These tests run on the files as committed.
 */

const CONFERENCE_DAY = '2026-12-05';
const speakers = speakersData.speakers as SpeakerRecord[];
const items = timetableData.items;

describe('json/speakers.json', () => {
    it('has unique speaker names (case-insensitive), since the timetable and sessions link by name', () => {
        const names = speakers.map((s) => s.speakerName.toLowerCase());
        expect(new Set(names).size).toBe(names.length);
    });

    it('uses only known speaker types and valid schedule fields', () => {
        for (const s of speakers) {
            expect(SPEAKER_TYPES as readonly string[], s.speakerName).toContain(s.type);
            expect(validateSchedule(s), s.speakerName).toEqual([]);
        }
    });

    it('seeds every speaker as embargoed unless deliberately published, with a photo path', () => {
        for (const s of speakers) {
            expect(typeof s.isPublishable, s.speakerName).toBe('boolean');
            expect(s.imgSrc, s.speakerName).toMatch(/^\//);
        }
    });
});

describe('json/speakers.json photos', () => {
    it('point at opaque photo ids (img-<12 hex>), never at the speaker name', () => {
        for (const speaker of speakers) {
            const photoId = uploadedPhotoId(speaker.imgSrc);
            expect(photoId && isPhotoId(photoId), speaker.speakerName).toBe(true);
        }
    });
});

describe('json/timetable.json', () => {
    it('has unique ids and only valid records', () => {
        expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
        for (const record of items) expect(validateTimetableRecord(record), record.id).toEqual([]);
    });

    it('ids are safe document ids (the admin refuses anything else)', () => {
        for (const record of items) expect(record.id).toMatch(/^[a-z0-9-]+$/);
    });

    it('ids are opaque (ses-<12 hex>): they are the public session ids, so they must carry no time or name', () => {
        for (const record of items) expect(isSessionId(record.id), record.id).toBe(true);
    });

    it('has no overlapping items within a column, and nothing overlapping a full-width item', () => {
        const span = (i: (typeof items)[number]) => [Date.parse(i.startTime), Date.parse(i.endTime)] as const;
        const clashes: string[] = [];
        for (const a of items) {
            for (const b of items) {
                if (a.id >= b.id) continue;
                if (a.track !== 'all' && b.track !== 'all' && a.track !== b.track) continue;
                const [aStart, aEnd] = span(a);
                const [bStart, bEnd] = span(b);
                if (aStart < bEnd && bStart < aEnd) clashes.push(`${a.id} / ${b.id}`);
            }
        }
        expect(clashes).toEqual([]);
    });

    it('keeps breaks in the column they belong to, not across all three', () => {
        for (const record of items.filter((i) => i.kind === 'break')) expect(record.track, record.id).not.toBe('all');
    });

    it('every presenter that matches a speaker uses the exact spelling of the speaker name', () => {
        const byLower = new Map(speakers.map((s) => [s.speakerName.toLowerCase(), s.speakerName]));
        for (const record of items) {
            const exact = byLower.get(((record as { speakerName?: string }).speakerName ?? '').toLowerCase());
            if (exact) expect((record as { speakerName?: string }).speakerName, record.id).toBe(exact);
        }
    });

    it('is on the conference day', () => {
        for (const record of items) expect(record.startTime.slice(0, 10), record.id).toBe(CONFERENCE_DAY);
    });
});
