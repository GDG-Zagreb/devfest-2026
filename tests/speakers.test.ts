import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HOUR, iso, NOW, speaker } from './helpers/fixtures';
import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { MAX_FEATURED } from '@/lib/speaker-constants';
import { buildSpeakerData, getFeaturedSpeakers, getLiveSpeakers, getSpeakerData, getSpeakerRecords, isLive, speakerSeed, toEntry, validateSchedule } from '@/lib/speakers';

describe('isLive (the speaker embargo rule)', () => {
    it('is false while isPublishable is false, whatever the dates say', () => {
        expect(isLive(speaker({ isPublishable: false }), NOW)).toBe(false);
        expect(isLive(speaker({ isPublishable: false, publishAt: iso(-5) }), NOW)).toBe(false);
        expect(isLive(speaker({ isPublishable: false, publishAt: iso(-5), unpublishAt: iso(5) }), NOW)).toBe(false);
    });

    it('is true when publishable with no schedule', () => {
        expect(isLive(speaker(), NOW)).toBe(true);
    });

    it('stays hidden until publishAt, and is live from that exact moment', () => {
        const scheduled = speaker({ publishAt: iso(2) });
        expect(isLive(scheduled, NOW)).toBe(false);
        expect(isLive(scheduled, new Date(NOW.getTime() + 2 * HOUR - 1))).toBe(false);
        expect(isLive(scheduled, new Date(NOW.getTime() + 2 * HOUR))).toBe(true);
    });

    it('a revealed speaker stays visible (the admin never sets unpublishAt)', () => {
        const revealed = speaker({ publishAt: iso(-48) });
        expect(isLive(revealed, NOW)).toBe(true);
        expect(isLive(revealed, new Date(NOW.getTime() + 365 * 24 * HOUR))).toBe(true);
    });

    it('a hand-written unpublishAt hides the speaker from that moment on', () => {
        const expiring = speaker({ unpublishAt: iso(1) });
        expect(isLive(expiring, NOW)).toBe(true);
        expect(isLive(expiring, new Date(NOW.getTime() + HOUR))).toBe(false);
    });

    it('fails closed on dates that cannot be parsed', () => {
        expect(isLive(speaker({ publishAt: 'tomorrow-ish' }), NOW)).toBe(false);
        expect(isLive(speaker({ unpublishAt: 'garbage' }), NOW)).toBe(false);
    });
});

describe('validateSchedule', () => {
    it('accepts no schedule and a valid window', () => {
        expect(validateSchedule(speaker())).toEqual([]);
        expect(validateSchedule(speaker({ publishAt: '2026-12-01T09:00:00+01:00', unpublishAt: '2026-12-06T09:00:00+01:00' }))).toEqual([]);
    });

    it('rejects dates without an offset, or that are not dates', () => {
        expect(validateSchedule(speaker({ publishAt: '2026-12-01T09:00:00' }))).toHaveLength(1);
        expect(validateSchedule(speaker({ publishAt: '2026-13-45T09:00:00+01:00' }))).toHaveLength(1);
        expect(validateSchedule(speaker({ unpublishAt: 'soon' }))).toHaveLength(1);
    });

    it('rejects an unpublishAt that is not after publishAt', () => {
        const problems = validateSchedule(speaker({ publishAt: '2026-12-05T09:00:00+01:00', unpublishAt: '2026-12-05T09:00:00+01:00' }));
        expect(problems.join()).toContain('unpublishAt must be after publishAt');
    });
});

describe('toEntry', () => {
    it('exposes only what the page needs, never embargo or scheduling metadata', () => {
        const entry = toEntry(speaker({ publishAt: iso(1), unpublishAt: iso(9), isFeatured: true }));
        expect(Object.keys(entry).sort()).toEqual(['bio', 'imgSrc', 'info', 'name', 'speakerInfo', 'speakerName', 'type']);
    });
});

describe('buildSpeakerData', () => {
    it('keeps valid documents and remembers the names of dropped ones, lowercased', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        const data = buildSpeakerData([
            { id: 'ada', data: { ...speaker() } },
            { id: 'grace', data: { ...speaker({ speakerName: 'Grace Hopper' }), publishAt: 'whenever' } },
            { id: 'no-name', data: { ...speaker({ speakerName: '' }), type: undefined } },
        ]);
        expect(data.records.map((s) => s.speakerName)).toEqual(['Ada Lovelace']);
        expect(data.withheld).toEqual(['grace hopper', 'no-name']);
        expect(data.unavailable).toBe(false);
    });
});

describe('where speaker records come from', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        vi.stubEnv('VERCEL', '');
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('uses the seed file on a developer machine with no credentials', async () => {
        expect(await getSpeakerRecords()).toBe(speakerSeed);
    });

    it('shows nothing on Vercel when Firestore is not configured (a stale snapshot could leak)', async () => {
        vi.stubEnv('VERCEL', '1');
        expect(await getSpeakerRecords()).toEqual([]);
    });

    it('reads Firestore when configured, in `order`, with documents lacking one last', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('speakers', {
            c: { ...speaker({ speakerName: 'C' }) },
            b: { ...speaker({ speakerName: 'B' }), order: 2 },
            a: { ...speaker({ speakerName: 'A' }), order: 1 },
        });
        expect((await getSpeakerRecords()).map((s) => s.speakerName)).toEqual(['A', 'B', 'C']);
    });

    it('ignores (hides) a malformed document and keeps the rest', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('speakers', {
            good: { ...speaker({ speakerName: 'Good' }), order: 1 },
            noFlag: { ...speaker({ speakerName: 'No flag' }), isPublishable: 'yes', order: 2 },
            badDate: { ...speaker({ speakerName: 'Bad date' }), publishAt: 'whenever', order: 3 },
            noName: { ...speaker({ speakerName: '' }), order: 4 },
        });
        expect((await getSpeakerRecords()).map((s) => s.speakerName)).toEqual(['Good']);
    });

    it('says so when the speakers are unavailable, so callers can fail closed', async () => {
        vi.stubEnv('VERCEL', '1');
        expect(await getSpeakerData()).toEqual({ records: [], withheld: [], unavailable: true });

        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getSpeakerData()).toMatchObject({ records: [], unavailable: true });
    });

    it('reports dropped documents by name', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('speakers', {
            good: { ...speaker({ speakerName: 'Good' }), order: 1 },
            bad: { ...speaker({ speakerName: 'Bad One' }), publishAt: 'whenever', order: 2 },
        });
        const data = await getSpeakerData();
        expect(data.records.map((s) => s.speakerName)).toEqual(['Good']);
        expect(data.withheld).toEqual(['bad one']);
        expect(data.unavailable).toBe(false);
    });

    it('shows nothing, not the seed file, when Firestore is configured but fails', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getSpeakerRecords()).toEqual([]);
        expect(await getLiveSpeakers(NOW)).toEqual([]);
    });
});

describe('public speaker lists', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    });

    const seedMany = (speakers: Record<string, ReturnType<typeof speaker>>) =>
        db.seed('speakers', Object.fromEntries(Object.entries(speakers).map(([id, data], index) => [id, { ...data, order: index }])));

    it('getLiveSpeakers drops hidden and not-yet-revealed speakers', async () => {
        seedMany({
            live: speaker({ speakerName: 'Live' }),
            hidden: speaker({ speakerName: 'Hidden', isPublishable: false }),
            later: speaker({ speakerName: 'Later', publishAt: iso(3) }),
        });
        expect((await getLiveSpeakers(NOW)).map((s) => s.speakerName)).toEqual(['Live']);
        expect((await getLiveSpeakers(new Date(NOW.getTime() + 3 * HOUR))).map((s) => s.speakerName)).toEqual(['Live', 'Later']);
    });

    it('getFeaturedSpeakers needs featured AND live, so a featured but hidden speaker never shows', async () => {
        seedMany({
            a: speaker({ speakerName: 'Featured live', isFeatured: true }),
            b: speaker({ speakerName: 'Featured hidden', isFeatured: true, isPublishable: false }),
            c: speaker({ speakerName: 'Featured scheduled', isFeatured: true, publishAt: iso(1) }),
            d: speaker({ speakerName: 'Plain live' }),
        });
        expect((await getFeaturedSpeakers(NOW)).map((s) => s.speakerName)).toEqual(['Featured live']);
        // ... and it appears on its own at reveal time.
        expect((await getFeaturedSpeakers(new Date(NOW.getTime() + HOUR))).map((s) => s.speakerName)).toEqual(['Featured live', 'Featured scheduled']);
    });

    it(`getFeaturedSpeakers returns at most MAX_FEATURED (${MAX_FEATURED}), in order`, async () => {
        const many = Object.fromEntries(
            Array.from({ length: MAX_FEATURED + 3 }, (_, i) => [`s${i}`, speaker({ speakerName: `Speaker ${String(i).padStart(2, '0')}`, isFeatured: true })])
        );
        seedMany(many);
        const featured = await getFeaturedSpeakers(NOW);
        expect(featured).toHaveLength(MAX_FEATURED);
        expect(featured[0].speakerName).toBe('Speaker 00');
    });
});
