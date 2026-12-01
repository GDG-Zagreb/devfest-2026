import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HOUR, iso, item, itemDoc, NOW, speaker, speakerData } from './helpers/fixtures';
import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { DEFAULT_STAGE_NAMES, MAX_STAGE_NAME } from '@/lib/timetable-constants';
import {
    buildPublicTimetable,
    getPublicTimetable,
    getStageNames,
    getTimetableRecords,
    itemOutcome,
    parseStageNames,
    speakerLookup,
    speakerMap,
    validateTimetableRecord,
} from '@/lib/timetable';

describe('itemOutcome (the one timetable embargo rule)', () => {
    const ada = speaker();

    it('shows a published item whose speaker is live', () => {
        expect(itemOutcome(item(), ada, NOW)).toBe('shown');
    });

    it('shows a published item that names someone without a speaker record, exactly as typed', () => {
        expect(itemOutcome(item({ speakerName: 'Jasper' }), undefined, NOW)).toBe('shown');
    });

    it('turns a hidden session into "to be announced", even with a live speaker', () => {
        expect(itemOutcome(item({ isPublishable: false }), ada, NOW)).toBe('tba');
    });

    it('turns a session of a hidden or not-yet-revealed speaker into "to be announced", even when the item is published', () => {
        expect(itemOutcome(item(), speaker({ isPublishable: false }), NOW)).toBe('tba');
        expect(itemOutcome(item(), speaker({ publishAt: iso(1) }), NOW)).toBe('tba');
        expect(itemOutcome(item(), speaker({ publishAt: iso(1) }), new Date(NOW.getTime() + HOUR))).toBe('shown');
    });

    it('omits hidden breaks and general items instead of announcing them', () => {
        expect(itemOutcome(item({ kind: 'break', speakerName: undefined, isPublishable: false }), undefined, NOW)).toBe('omitted');
        expect(itemOutcome(item({ kind: 'general', isPublishable: true }), speaker({ isPublishable: false }), NOW)).toBe('omitted');
    });
});

describe('buildPublicTimetable', () => {
    it('never leaks a hidden speaker: the slot says "To be announced" and carries no name, title or profile', () => {
        const hidden = speaker({ speakerName: 'Secret Person', name: 'Secret Talk', isPublishable: false });
        const [slot] = buildPublicTimetable([item({ speakerName: 'Secret Person', title: 'Secret Talk' })], speakerData([hidden]), NOW);

        expect(slot).toMatchObject({ title: 'To be announced', tba: true });
        expect(JSON.stringify(slot)).not.toMatch(/Secret/);
        expect(slot.presenter).toBeUndefined();
        expect(slot.speaker).toBeUndefined();
        expect(slot.description).toBeUndefined();
    });

    it('attaches the speaker profile only for a shown item, and uses the speaker talk title by default', () => {
        const [shown] = buildPublicTimetable([item()], speakerData([speaker()]), NOW);
        expect(shown.tba).toBe(false);
        expect(shown.title).toBe('Notes on the Analytical Engine');
        expect(shown.presenter).toEqual({ name: 'Ada Lovelace', role: 'Analyst, Engine Co.' });
        expect(shown.speaker?.bio).toBe('First programmer.');
        expect(Object.keys(shown.speaker ?? {})).not.toContain('isPublishable');
    });

    it('an item title overrides the speaker talk title; descriptions are trimmed', () => {
        const [shown] = buildPublicTimetable([item({ title: ' Custom ', description: '  About  ' })], speakerData([speaker()]), NOW);
        expect(shown.title).toBe('Custom');
        expect(shown.description).toBe('About');
    });

    it('matches speaker names case-insensitively', () => {
        const [shown] = buildPublicTimetable([item({ speakerName: 'ADA LOVELACE' })], speakerData([speaker()]), NOW);
        expect(shown.speaker?.speakerName).toBe('Ada Lovelace');
        expect(shown.presenter?.name).toBe('Ada Lovelace');
    });

    it('shows a free-text presenter without a profile', () => {
        const [shown] = buildPublicTimetable([item({ speakerName: 'Jasper', title: 'Workshop' })], speakerData(), NOW);
        expect(shown.presenter).toEqual({ name: 'Jasper', role: undefined });
        expect(shown.speaker).toBeUndefined();
    });

    it('never shows a blank title: a free-text presenter without a title is shown under their name', () => {
        const [shown] = buildPublicTimetable([item({ speakerName: 'Jasper', title: undefined })], speakerData(), NOW);
        expect(shown).toMatchObject({ title: 'Jasper', tba: false, presenter: { name: 'Jasper' } });
    });

    it('drops hidden non-session items and keeps visible ones', () => {
        const items = buildPublicTimetable(
            [
                item({ id: 'a', kind: 'break', title: 'Lunch', speakerName: undefined, isPublishable: false }),
                item({ id: 'b', kind: 'break', title: 'Coffee', speakerName: undefined, isPublishable: true }),
            ],
            speakerData(),
            NOW
        );
        expect(items.map((i) => i.id)).toEqual(['b']);
    });

    it('sorts by start time, then full-width before talks, workshops, builders', () => {
        const base = { speakerName: undefined, title: 'x', kind: 'general' as const };
        const ids = buildPublicTimetable(
            [
                item({ ...base, id: 'late', startTime: '2026-12-05T11:00:00+01:00', endTime: '2026-12-05T12:00:00+01:00', track: 'all' }),
                item({ ...base, id: 'builders', track: 'builders' }),
                item({ ...base, id: 'workshops', track: 'workshops' }),
                item({ ...base, id: 'talks', track: 'talks' }),
                item({ ...base, id: 'all', track: 'all' }),
            ],
            speakerData(),
            NOW
        ).map((i) => i.id);
        expect(ids).toEqual(['all', 'talks', 'workshops', 'builders', 'late']);
    });
});

describe('presenters whose speaker data could not be used (fail closed)', () => {
    const secret = item({ speakerName: 'Secret Person', title: 'Secret Talk' });
    const slot = (data: ReturnType<typeof speakerData>) => buildPublicTimetable([secret], data, NOW);

    it('hides a presenter whose speaker document was dropped as malformed', () => {
        const [only] = slot(speakerData([], { withheld: ['secret person'] }));
        expect(only).toMatchObject({ title: 'To be announced', tba: true });
        expect(JSON.stringify(only)).not.toMatch(/Secret/);
    });

    it('hides every named presenter when the speakers could not be read at all', () => {
        const items = buildPublicTimetable(
            [secret, item({ id: 'b', speakerName: 'Jasper', title: 'Free text' }), item({ id: 'c', kind: 'break', speakerName: undefined, title: 'Lunch' })],
            speakerData([], { unavailable: true }),
            NOW
        );
        expect(items.map((i) => [i.id, i.tba, i.title])).toEqual([
            [secret.id, true, 'To be announced'],
            ['b', true, 'To be announced'],
            ['c', false, 'Lunch'], // items that name nobody do not depend on speaker data
        ]);
    });

    it('still shows a free-text presenter when the speaker data is healthy', () => {
        const [shown] = buildPublicTimetable([item({ speakerName: 'Jasper', title: 'Workshop' })], speakerData([speaker()], { withheld: ['somebody else'] }), NOW);
        expect(shown).toMatchObject({ tba: false, presenter: { name: 'Jasper' } });
    });

    it('speakerLookup.unverifiable ignores case and spaces, and never flags a name that has a record', () => {
        const lookup = speakerLookup(speakerData([speaker()], { withheld: ['grace hopper'] }));
        expect(lookup.unverifiable('  GRACE Hopper ')).toBe(true);
        expect(lookup.unverifiable('Ada Lovelace')).toBe(false);
        expect(lookup.unverifiable('Jasper')).toBe(false);
        expect(lookup.unverifiable(undefined)).toBe(false);
        expect(speakerLookup(speakerData([speaker()], { unavailable: true })).unverifiable('Ada Lovelace')).toBe(false);
    });

    it('itemOutcome treats an unverifiable presenter like a hidden speaker', () => {
        expect(itemOutcome(item(), undefined, NOW, true)).toBe('tba');
        expect(itemOutcome(item({ kind: 'general' }), undefined, NOW, true)).toBe('omitted');
    });
});

describe('speakerMap', () => {
    it('finds speakers regardless of case and returns undefined for unknown or empty names', () => {
        const find = speakerMap([speaker()]);
        expect(find('ada lovelace')?.speakerName).toBe('Ada Lovelace');
        expect(find('Nobody')).toBeUndefined();
        expect(find(undefined)).toBeUndefined();
        expect(find('')).toBeUndefined();
    });
});

describe('validateTimetableRecord', () => {
    const valid = () => ({ ...item() }) as Record<string, unknown>;

    it('accepts a good record', () => {
        expect(validateTimetableRecord(valid())).toEqual([]);
    });

    it('accepts an item with a title and no presenter, and one with a presenter and no title', () => {
        expect(validateTimetableRecord({ ...valid(), title: 'Opening', speakerName: undefined })).toEqual([]);
        expect(validateTimetableRecord({ ...valid(), title: undefined })).toEqual([]);
    });

    it.each([
        ['track', { track: 'main' }],
        ['kind', { kind: 'party' }],
        ['isPublishable', { isPublishable: 'yes' }],
        ['title or a speakerName', { title: '  ', speakerName: undefined }],
        ['startTime', { startTime: '2026-12-05T10:15:00' }],
        ['endTime', { endTime: 'later' }],
        ['endTime must be after startTime', { endTime: '2026-12-05T10:15:00+01:00' }],
        ['title must be a string', { title: 5 }],
    ])('rejects a bad %s', (expected, patch) => {
        const problems = validateTimetableRecord({ ...valid(), ...patch });
        expect(problems.join('; ')).toContain(expected);
    });

    it('accepts "all" as a track', () => {
        expect(validateTimetableRecord({ ...valid(), track: 'all' })).toEqual([]);
    });
});

describe('guided starts', () => {
    const base = { ...itemDoc({ startTime: '2026-12-05T11:30:00+01:00', endTime: '2026-12-05T13:00:00+01:00' }) } as Record<string, unknown>;
    const starts = ['2026-12-05T11:30:00+01:00', '2026-12-05T12:00:00+01:00', '2026-12-05T12:30:00+01:00'];

    it('are valid inside the item, with the first at the item start', () => {
        expect(validateTimetableRecord({ ...base, guidedStarts: starts })).toEqual([]);
        expect(validateTimetableRecord({ ...base, guidedStarts: [] })).toEqual([]);
    });

    it('may be left out entirely', () => {
        expect(validateTimetableRecord(base)).toEqual([]);
    });

    it('must fall between the start and the end (the end itself is not a start)', () => {
        expect(validateTimetableRecord({ ...base, guidedStarts: ['2026-12-05T11:00:00+01:00'] })).toContain('guidedStarts must fall between startTime and endTime');
        expect(validateTimetableRecord({ ...base, guidedStarts: ['2026-12-05T13:00:00+01:00'] })).toContain('guidedStarts must fall between startTime and endTime');
    });

    it('must be real times with an offset, in a list, without repeats, and not too many', () => {
        for (const bad of ['11:30', 'x', 5, null, { 0: 'a' }]) {
            expect(validateTimetableRecord({ ...base, guidedStarts: bad }).join(), String(bad)).toMatch(/guidedStarts must be a list/);
        }
        expect(validateTimetableRecord({ ...base, guidedStarts: ['2026-12-05T11:30:00', '2026-12-05T12:00:00+01:00'] }).join()).toMatch(/guidedStarts must be a list/);
        expect(validateTimetableRecord({ ...base, guidedStarts: [starts[0], starts[0]] })).toContain('guidedStarts must not repeat a time');
        const seven = Array.from({ length: 7 }, (_, i) => `2026-12-05T11:${String(30 + i).padStart(2, '0')}:00+01:00`);
        expect(validateTimetableRecord({ ...base, guidedStarts: seven }).join()).toMatch(/up to 6 times/);
    });

    it('show on a shown item in time order, and never on a "To be announced" slot', () => {
        const record = item({ guidedStarts: [starts[1], starts[0]], startTime: starts[0], endTime: '2026-12-05T13:00:00+01:00' });
        const [shown] = buildPublicTimetable([record], speakerData([speaker()]), NOW);
        expect(shown.guidedStarts).toEqual([starts[0], starts[1]]);

        const [tba] = buildPublicTimetable([record], speakerData([speaker({ isPublishable: false })]), NOW);
        expect(tba).toMatchObject({ tba: true, title: 'To be announced' });
        expect(JSON.stringify(tba)).not.toContain('guidedStarts');
        expect(tba).not.toHaveProperty('guidedStarts');
    });

    it('are left off an item without any', () => {
        const [shown] = buildPublicTimetable([item()], speakerData([speaker()]), NOW);
        expect(shown.guidedStarts).toBeUndefined();
    });
});

describe('parseStageNames', () => {
    it('falls back to the defaults for missing or malformed values', () => {
        for (const value of [undefined, null, 'x', 5, []]) expect(parseStageNames(value)).toEqual(DEFAULT_STAGE_NAMES);
    });

    it('keeps valid names (trimmed) and fills the gaps', () => {
        expect(parseStageNames({ talks: ' Main stage ', workshops: '', builders: 7 })).toEqual({
            ...DEFAULT_STAGE_NAMES,
            talks: 'Main stage',
        });
    });

    it('ignores a name that is too long', () => {
        expect(parseStageNames({ talks: 'x'.repeat(MAX_STAGE_NAME + 1) }).talks).toBe(DEFAULT_STAGE_NAMES.talks);
        expect(parseStageNames({ talks: 'x'.repeat(MAX_STAGE_NAME) }).talks).toHaveLength(MAX_STAGE_NAME);
    });
});

describe('where timetable records come from', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        vi.stubEnv('VERCEL', '');
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('shows nothing on Vercel without Firestore, and uses the seed locally', async () => {
        expect((await getTimetableRecords()).length).toBeGreaterThan(0);
        vi.stubEnv('VERCEL', '1');
        expect(await getTimetableRecords()).toEqual([]);
    });

    it('reads Firestore, ignoring malformed documents, ordered by `order`', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        const ok = itemDoc();
        db.seed('timetable', {
            second: { ...ok, order: 2 },
            first: { ...ok, order: 1 },
            broken: { ...ok, endTime: 'nope', order: 0 },
        });
        expect((await getTimetableRecords()).map((r) => r.id)).toEqual(['first', 'second']);
    });

    it('shows nothing when Firestore is configured but fails', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getTimetableRecords()).toEqual([]);
        expect(await getPublicTimetable(NOW)).toEqual([]);
    });

    it('getPublicTimetable combines both collections: an unpublished speaker turns the slot into TBA', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        const record = itemDoc();
        db.seed('timetable', { 'ses-000000000001': record });
        db.seed('speakers', { ada: { ...speaker({ isPublishable: false }), order: 0 } });
        expect((await getPublicTimetable(NOW)).map((i) => [i.id, i.tba])).toEqual([['ses-000000000001', true]]);

        db.seed('speakers', { ada: { ...speaker({ isPublishable: true }), order: 0 } });
        expect((await getPublicTimetable(NOW)).map((i) => [i.id, i.tba])).toEqual([['ses-000000000001', false]]);
    });

    it('getPublicTimetable hides the presenter of a malformed speaker document, and of every speaker when speakers fail to load', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('timetable', { 'ses-000000000001': itemDoc() });
        db.seed('speakers', { ada: { ...speaker(), publishAt: 'tomorrow', order: 0 } });
        expect((await getPublicTimetable(NOW)).map((i) => [i.id, i.tba, i.title])).toEqual([['ses-000000000001', true, 'To be announced']]);

        // Healthy timetable read, failing speakers read: nothing named may leak.
        db.seed('speakers', { ada: { ...speaker(), order: 0 } });
        const real = db.collection.bind(db);
        vi.spyOn(db, 'collection').mockImplementation((name: string) => {
            if (name === 'speakers') throw new Error('UNAVAILABLE');
            return real(name);
        });
        expect((await getPublicTimetable(NOW)).map((i) => [i.id, i.tba])).toEqual([['ses-000000000001', true]]);
    });

    it('stage names: defaults when unconfigured or on error, stored names otherwise', async () => {
        expect(await getStageNames()).toEqual(DEFAULT_STAGE_NAMES);

        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('settings', { timetable: { stageNames: { talks: 'Main stage' } } });
        expect(await getStageNames()).toEqual({ ...DEFAULT_STAGE_NAMES, talks: 'Main stage' });

        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getStageNames()).toEqual(DEFAULT_STAGE_NAMES);
    });
});
