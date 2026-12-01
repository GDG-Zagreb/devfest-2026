import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { HOUR, iso, itemDoc, NOW, speaker, speakerData } from './helpers/fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { buildPublishedSessions, getEvent, getPublishedSession, getPublishedSessions, isSessionType } from '@/lib/sessions';
import { DEFAULT_STAGE_NAMES } from '@/lib/timetable-constants';
import type { TimetableRecord } from '@/lib/timetable';

const record = (overrides: Partial<TimetableRecord> = {}): TimetableRecord => ({ ...itemDoc(overrides), id: overrides.id ?? 'ses-000000000001' });
const build = (records: TimetableRecord[], speakers = speakerData([speaker()]), now = NOW) =>
    buildPublishedSessions(records, speakers, DEFAULT_STAGE_NAMES, now);

describe('buildPublishedSessions: what appears', () => {
    it('turns a published session item into the public shape, with the speaker details', () => {
        const [session] = build([record()]);
        expect(session).toEqual({
            id: 'ses-000000000001',
            type: 'talk',
            title: 'Notes on the Analytical Engine',
            description: 'A talk about programs.',
            room: 'Talks',
            startTime: '2026-12-05T10:15:00+01:00',
            endTime: '2026-12-05T10:45:00+01:00',
            guidedStarts: [],
            presenters: [{ name: 'Ada Lovelace', company: 'Engine Co.', photoUrl: expect.stringMatching(/^https?:\/\/.+\/speaker-photos\/2026\/ada\.jpg$/) }],
        });
    });

    it('exposes the guided starts of a session people can join at several points, in time order (always a list)', () => {
        const starts = ['2026-12-05T10:30:00+01:00', '2026-12-05T10:15:00+01:00', '2026-12-05T10:30:00+01:00'.replace('30:00', '40:00')];
        const [session] = build([record({ guidedStarts: starts })]);
        expect(session.guidedStarts).toEqual(['2026-12-05T10:15:00+01:00', '2026-12-05T10:30:00+01:00', '2026-12-05T10:40:00+01:00']);
        expect(build([record()])[0].guidedStarts).toEqual([]);
        expect(build([record({ guidedStarts: [] })])[0].guidedStarts).toEqual([]);
    });

    it('never exposes the guided starts of a session that is not shown', () => {
        const hidden = build([record({ guidedStarts: ['2026-12-05T10:15:00+01:00'] })], speakerData([speaker({ isPublishable: false })]));
        expect(hidden).toEqual([]);
    });

    it('uses the stage name as the room, so renaming a stage in /admin renames it here', () => {
        const [session] = buildPublishedSessions([record({ track: 'builders' })], speakerData([speaker()]), { ...DEFAULT_STAGE_NAMES, builders: 'Hall B' }, NOW);
        expect(session.room).toBe('Hall B');
    });

    it('the item text overrides the speaker text', () => {
        const [session] = build([record({ title: ' Own title ', description: ' Own text ' })]);
        expect(session).toMatchObject({ title: 'Own title', description: 'Own text' });
    });

    it('skips breaks, general items and items that span every stage (no room)', () => {
        expect(
            build([
                record({ id: 'a', kind: 'break', speakerName: undefined, title: 'Lunch' }),
                record({ id: 'b', kind: 'general', speakerName: undefined, title: 'Opening' }),
                record({ id: 'c', track: 'all' }),
            ])
        ).toEqual([]);
    });

    it('shows a free-text presenter (no speaker record) with just a name', () => {
        const [session] = build([record({ speakerName: 'Jasper', title: 'Workshop', description: undefined })], speakerData());
        expect(session).toMatchObject({ title: 'Workshop', description: '', presenters: [{ name: 'Jasper', company: null, photoUrl: null }] });
    });

    it('shows a session with a title and no presenter, with an empty presenters list', () => {
        const [session] = build([record({ speakerName: undefined, title: 'Open space' })], speakerData());
        expect(session.presenters).toEqual([]);
    });

    it('gives a null company when the speaker has none', () => {
        const [session] = build([record()], speakerData([speaker({ company: undefined })]));
        expect(session.presenters[0].company).toBeNull();
    });
});

describe('buildPublishedSessions: type', () => {
    it.each([
        ['Talk', 'talks', 'talk'],
        ['Workshop', 'workshops', 'workshop'],
        ['Pitch', 'builders', 'pitch'],
        ['Workshop', 'talks', 'workshop'],
    ])('a %s speaker in the %s column is a %s', (speakerType, track, expected) => {
        const [session] = build([record({ track: track as TimetableRecord['track'] })], speakerData([speaker({ type: speakerType })]));
        expect(session.type).toBe(expected);
    });

    it('without a speaker record, the stage decides: workshops column = workshop, anything else = talk', () => {
        const types = build(
            [record({ id: 'a', track: 'workshops', speakerName: 'X', title: 'x' }), record({ id: 'b', track: 'talks', speakerName: 'Y', title: 'y' }), record({ id: 'c', track: 'builders', speakerName: 'Z', title: 'z' })],
            speakerData()
        ).map((s) => [s.id, s.type]);
        expect(types).toEqual([['a', 'workshop'], ['b', 'talk'], ['c', 'talk']]);
    });
});

describe('buildPublishedSessions: embargo', () => {
    it('hides a session of a hidden or not-yet-revealed speaker, and shows it at the reveal time', () => {
        expect(build([record()], speakerData([speaker({ isPublishable: false })]))).toEqual([]);

        const scheduled = speakerData([speaker({ publishAt: iso(2) })]);
        expect(build([record()], scheduled)).toEqual([]);
        expect(build([record()], scheduled, new Date(NOW.getTime() + 2 * HOUR))).toHaveLength(1);
    });

    it('hides an item that is not published, even with a live speaker', () => {
        expect(build([record({ isPublishable: false })])).toEqual([]);
    });

    it('never leaks the embargoed speaker: no name, title, description, photo', () => {
        const hidden = speaker({ speakerName: 'Secret Person', name: 'Secret Talk', info: 'Secret info', isPublishable: false });
        const out = build([record({ speakerName: 'Secret Person', title: undefined })], speakerData([hidden]));
        expect(JSON.stringify(out)).not.toMatch(/Secret/);
        expect(out).toEqual([]);
    });

    it('hides a presenter whose speaker document was dropped as malformed', () => {
        expect(build([record({ speakerName: 'Grace Hopper', title: 'Her talk' })], speakerData([], { withheld: ['grace hopper'] }))).toEqual([]);
    });

    it('hides every named presenter when the speakers could not be read at all, but keeps unnamed sessions', () => {
        const out = build(
            [record({ id: 'a' }), record({ id: 'b', speakerName: 'Jasper', title: 'Free text' }), record({ id: 'c', speakerName: undefined, title: 'Open space' })],
            speakerData([], { unavailable: true })
        );
        expect(out.map((s) => s.id)).toEqual(['c']);
    });
});

describe('buildPublishedSessions: order', () => {
    it('sorts by start time, then id', () => {
        const at = (id: string, start: string) => record({ id, startTime: `2026-12-05T${start}:00+01:00`, endTime: `2026-12-05T${start.slice(0, 2)}:59:00+01:00` });
        const ids = build([at('b', '11:00'), at('c', '10:00'), at('a', '11:00')]).map((s) => s.id);
        expect(ids).toEqual(['c', 'a', 'b']);
    });
});

describe('the public functions read Firestore', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    const seedBasics = () => {
        db.seed('timetable', {
            'ses-000000000001': { ...itemDoc(), order: 1 },
            'ses-000000000002': { ...itemDoc({ track: 'workshops', speakerName: 'Grace Hopper' }), order: 2 },
            'ses-000000000003': { ...itemDoc({ kind: 'break', speakerName: undefined, title: 'Coffee' }), order: 3 },
        });
        db.seed('speakers', {
            ada: { ...speaker(), order: 0 },
            grace: { ...speaker({ speakerName: 'Grace Hopper', type: 'Workshop', name: 'Nanoseconds' }), order: 1 },
        });
        db.seed('settings', { timetable: { stageNames: { workshops: 'Lab' } } });
    };

    it('lists published sessions with the stage names from settings, and filters by type', async () => {
        seedBasics();
        expect((await getPublishedSessions(undefined, NOW)).map((s) => [s.id, s.type, s.room])).toEqual([
            ['ses-000000000001', 'talk', 'Talks'],
            ['ses-000000000002', 'workshop', 'Lab'],
        ]);
        expect((await getPublishedSessions('workshop', NOW)).map((s) => s.id)).toEqual(['ses-000000000002']);
        expect(await getPublishedSessions('pitch', NOW)).toEqual([]);
    });

    it('follows /admin changes: unpublishing a speaker removes the session, and its direct lookup is gone too', async () => {
        seedBasics();
        expect((await getPublishedSession('ses-000000000001', NOW))?.id).toBe('ses-000000000001');
        db.seed('speakers', { ada: { ...speaker({ isPublishable: false }), order: 0 } });
        expect(await getPublishedSession('ses-000000000001', NOW)).toBeUndefined();
    });

    it('unknown ids and non-session items are undefined', async () => {
        seedBasics();
        expect(await getPublishedSession('nope', NOW)).toBeUndefined();
        expect(await getPublishedSession('ses-000000000003', NOW)).toBeUndefined();
    });

    it('returns an empty list, never an error, when Firestore fails', async () => {
        seedBasics();
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        await expect(getPublishedSessions(undefined, NOW)).resolves.toEqual([]);
        await expect(getPublishedSession('ses-000000000001', NOW)).resolves.toBeUndefined();
    });

    it('does not break when a speaker document is malformed or sessions name nobody known', async () => {
        seedBasics();
        db.seed('speakers', { broken: { ...speaker({ speakerName: 'Broken' }), publishAt: 'whenever', order: 5 } });
        expect((await getPublishedSessions(undefined, NOW)).length).toBe(2);
    });

    it('returns nothing on Vercel when Firestore is not configured', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        vi.stubEnv('VERCEL', '1');
        expect(await getPublishedSessions(undefined, NOW)).toEqual([]);
    });
});

describe('event and types', () => {
    it('describes the event', () => {
        expect(getEvent()).toEqual({ name: 'GDG DevFest Croatia 2026', date: '2026-12-05', timezone: 'Europe/Zagreb' });
    });

    it('isSessionType accepts talk, workshop and pitch, lowercase only', () => {
        for (const value of ['talk', 'workshop', 'pitch']) expect(isSessionType(value)).toBe(true);
        for (const value of ['Talk', 'keynote', '']) expect(isSessionType(value)).toBe(false);
    });
});
