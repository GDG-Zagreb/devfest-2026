import { revalidatePath, updateTag } from 'next/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_TOKEN, db, fakeFirebaseAdmin, resetDb, signInAsAdmin, tokens } from './helpers/admin-mocks';
import { iso, itemDoc, NOW, speaker } from './helpers/fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { createTimetableItem, deleteTimetableItem, listTimetable, updateStageNames, updateTimetableItem, type TimetableAdminData } from '@/app/admin/timetable-actions';
import { isSessionId } from '@/lib/ids';
import { DEFAULT_STAGE_NAMES } from '@/lib/timetable-constants';

const doc = itemDoc;

/** The three seeded documents most tests start from. */
function seedBasics() {
    db.seed('timetable', {
        'ses-000000000001': doc(),
        'ses-000000000002': doc({ id: 'x', track: 'workshops', speakerName: undefined, title: 'Workshop block' }),
        'ses-000000000004': doc({ id: 'x', track: 'all', kind: 'general', speakerName: undefined, title: 'Lunch', startTime: '2026-12-05T11:00:00+01:00', endTime: '2026-12-05T12:00:00+01:00' }),
    });
    db.seed('speakers', { ada: { ...speaker(), order: 0 } });
}

function data(result: Awaited<ReturnType<typeof listTimetable>>): TimetableAdminData {
    if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
    return result.data;
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    resetDb();
    signInAsAdmin(vi.stubEnv.bind(vi));
    tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
});

describe('who may call the timetable actions', () => {
    it('refuses someone who is not on the allowlist, and writes and revalidates nothing', async () => {
        seedBasics();
        const results = await Promise.all([
            listTimetable('stranger'),
            updateTimetableItem('stranger', 'ses-000000000001', { isPublishable: false }),
            updateStageNames('stranger', DEFAULT_STAGE_NAMES),
            deleteTimetableItem('stranger', 'ses-000000000001'),
            createTimetableItem('stranger', { kind: 'break', track: 'talks', startTime: '2026-12-05T16:00:00+01:00', endTime: '2026-12-05T16:15:00+01:00', title: 'Coffee' }),
            updateTimetableItem(undefined as unknown as string, 'ses-000000000001', { isPublishable: false }),
        ]);
        for (const result of results) expect(result.ok).toBe(false);
        expect(db.writes).toEqual([]);
        expect(db.read('timetable', 'ses-000000000001')?.isPublishable).toBe(true);
        expect(db.read('timetable', 'ses-000000000001')).toBeDefined();
        expect(updateTag).not.toHaveBeenCalled();
        expect(revalidatePath).not.toHaveBeenCalled();
    });
});

describe('listTimetable', () => {
    it('returns the items in time order with what visitors currently get and who the presenter is', async () => {
        seedBasics();
        db.seed('timetable', {
            ghost: doc({ speakerName: 'Jasper', track: 'builders', title: 'Typed presenter' }),
            hiddenSpeaker: doc({ speakerName: 'Grace Hopper', track: 'builders', startTime: '2026-12-05T13:00:00+01:00', endTime: '2026-12-05T13:30:00+01:00' }),
            unpublished: doc({ isPublishable: false, track: 'builders', startTime: '2026-12-05T14:00:00+01:00', endTime: '2026-12-05T14:30:00+01:00' }),
            hiddenBreak: doc({ kind: 'break', isPublishable: false, speakerName: undefined, title: 'Break', track: 'talks', startTime: '2026-12-05T15:00:00+01:00', endTime: '2026-12-05T15:15:00+01:00' }),
        });
        db.seed('speakers', { grace: { ...speaker({ speakerName: 'Grace Hopper', isPublishable: false }), order: 1 } });

        const { items } = data(await listTimetable(ADMIN_TOKEN));
        const summary = Object.fromEntries(items.map((i) => [i.id, [i.outcome, i.presenter]]));
        expect(summary).toMatchObject({
            'ses-000000000001': ['shown', 'live'],
            ghost: ['shown', 'no-record'],
            hiddenSpeaker: ['tba', 'not-live'],
            unpublished: ['tba', 'live'],
            hiddenBreak: ['omitted', 'none'],
        });
        const starts = items.map((i) => Date.parse(i.startTime));
        expect(starts).toEqual([...starts].sort((a, b) => a - b));
    });

    it('flags overlaps within a column and against full-width items, but not across columns', async () => {
        seedBasics();
        db.seed('timetable', {
            clash: doc({ startTime: '2026-12-05T10:30:00+01:00', endTime: '2026-12-05T11:30:00+01:00' }),
        });
        const { items } = data(await listTimetable(ADMIN_TOKEN));
        const overlaps = Object.fromEntries(items.map((i) => [i.id, [...i.overlaps].sort()]));
        // ses-000000000001 (10:15-10:45) and clash (10:30-11:30) share the talks column; clash also runs into the 11:00 full-width lunch.
        expect(overlaps['ses-000000000001']).toEqual(['clash']);
        expect(overlaps.clash).toEqual(['ses-000000000001', 'ses-000000000004']);
        expect(overlaps['ses-000000000004']).toEqual(['clash']);
        // The workshops block is a different column and does not touch the lunch.
        expect(overlaps['ses-000000000002']).toEqual([]);
    });

    it('agrees with the public site about a malformed speaker document: hidden everywhere, so the item is TBA', async () => {
        seedBasics();
        // Valid enough to look live, but dropped by the public loader because `info` is empty.
        db.seed('speakers', { ada: { ...speaker({ info: '' }), order: 0 } });
        const { items } = data(await listTimetable(ADMIN_TOKEN));
        expect(items.find((i) => i.id === 'ses-000000000001')).toMatchObject({ outcome: 'tba', presenter: 'not-live' });
    });

    it('lists malformed documents separately instead of failing', async () => {
        seedBasics();
        db.seed('timetable', { broken: { ...doc(), endTime: 'nope' } });
        const result = data(await listTimetable(ADMIN_TOKEN));
        expect(result.items.map((i) => i.id)).not.toContain('broken');
        expect(result.invalid).toEqual([{ id: 'broken', problems: expect.arrayContaining([expect.stringContaining('endTime')]) }]);
    });

    it('returns the stored stage names, or the defaults', async () => {
        seedBasics();
        expect(data(await listTimetable(ADMIN_TOKEN)).stageNames).toEqual(DEFAULT_STAGE_NAMES);
        db.seed('settings', { timetable: { stageNames: { talks: 'Main stage' } } });
        expect(data(await listTimetable(ADMIN_TOKEN)).stageNames).toEqual({ ...DEFAULT_STAGE_NAMES, talks: 'Main stage' });
    });
});

describe('updateTimetableItem', () => {
    beforeEach(seedBasics);

    it('flips the publish switch, expires the cache and rebuilds /agenda', async () => {
        const result = await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { isPublishable: false });
        expect(data(result).items.find((i) => i.id === 'ses-000000000001')).toMatchObject({ isPublishable: false, outcome: 'tba' });
        expect(db.read('timetable', 'ses-000000000001')?.isPublishable).toBe(false);
        expect(updateTag).toHaveBeenCalledWith('timetable');
        expect(revalidatePath).toHaveBeenCalledWith('/agenda');
    });

    it('works with the opaque session ids used in production', async () => {
        db.seed('timetable', { 'ses-3fa9c27b01de': doc() });
        expect((await updateTimetableItem(ADMIN_TOKEN, 'ses-3fa9c27b01de', { isPublishable: false })).ok).toBe(true);
        expect(db.read('timetable', 'ses-3fa9c27b01de')?.isPublishable).toBe(false);
    });

    it('moves an item to another stage and changes its times', async () => {
        await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { track: 'builders', startTime: '2026-12-05T16:00:00+01:00', endTime: '2026-12-05T16:30:00+01:00' });
        expect(db.read('timetable', 'ses-000000000001')).toMatchObject({ track: 'builders', startTime: '2026-12-05T16:00:00+01:00', endTime: '2026-12-05T16:30:00+01:00' });
    });

    it('trims text, and clears title, description or presenter when emptied or null (the field is removed)', async () => {
        await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { title: '  New title  ', description: ' About ' });
        expect(db.read('timetable', 'ses-000000000001')).toMatchObject({ title: 'New title', description: 'About' });

        await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { description: '   ', title: null });
        expect(db.read('timetable', 'ses-000000000001')).not.toHaveProperty('description');
        expect(db.read('timetable', 'ses-000000000001')).not.toHaveProperty('title');
    });

    it('allows overlaps (moving a block passes through them) and reports them', async () => {
        const result = await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000002', { track: 'talks' });
        expect(data(result).items.find((i) => i.id === 'ses-000000000002')?.overlaps).toContain('ses-000000000001');
    });

    it('refuses an end before the start, with a readable message, and writes nothing', async () => {
        const result = await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { endTime: '2026-12-05T10:00:00+01:00' });
        expect(result).toEqual({ ok: false, error: 'End time must be after start time.' });
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('refuses times without an offset and unknown stages', async () => {
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { startTime: '2026-12-05T10:00:00' })).toMatchObject({ ok: false, error: expect.stringContaining('Start time') });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { track: 'main' as never })).toEqual({ ok: false, error: 'Choose a stage.' });
        expect(db.writes).toEqual([]);
    });

    it('refuses to leave an item with neither a title nor a presenter', async () => {
        const result = await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000002', { title: null });
        expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/title or a speakerName/i) });
        expect(db.read('timetable', 'ses-000000000002')?.title).toBe('Workshop block');
    });

    it('refuses over-long text and non-text values', async () => {
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { title: 'x'.repeat(201) })).toEqual({ ok: false, error: 'Title is too long (max 200 characters).' });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { description: 'x'.repeat(501) })).toEqual({ ok: false, error: 'Description is too long (max 500 characters).' });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { speakerName: 'x'.repeat(81) })).toMatchObject({ ok: false });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { title: 5 as never })).toEqual({ ok: false, error: 'Title must be text.' });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { isPublishable: 'yes' as never })).toMatchObject({ ok: false });
        expect(db.writes).toEqual([]);
    });

    it('refuses fields outside the allowlist, so a forged request cannot rewrite a document', async () => {
        const result = await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', { kind: 'break', order: 0 } as never);
        expect(result).toEqual({ ok: false, error: 'Cannot change "kind".' });
        expect(db.writes).toEqual([]);
    });

    it('refuses an empty change, an unknown item, and ids that are not plain document ids', async () => {
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', {})).toEqual({ ok: false, error: 'Nothing to change.' });
        expect(await updateTimetableItem(ADMIN_TOKEN, 'nope', { isPublishable: true })).toEqual({ ok: false, error: 'Item not found.' });
        for (const id of ['a/b', '../x', 'UPPER', '', 'with space']) {
            expect(await updateTimetableItem(ADMIN_TOKEN, id, { isPublishable: true })).toEqual({ ok: false, error: 'Invalid item.' });
        }
        expect(await updateTimetableItem(ADMIN_TOKEN, 'ses-000000000001', null as never)).toEqual({ ok: false, error: 'Invalid change.' });
    });

    it('turns a session into "To be announced" for the public when its speaker goes hidden, without touching the item', async () => {
        db.seed('speakers', { ada: { ...speaker({ isPublishable: false }), order: 0 } });
        const { items } = data(await listTimetable(ADMIN_TOKEN));
        expect(items.find((i) => i.id === 'ses-000000000001')).toMatchObject({ isPublishable: true, outcome: 'tba', presenter: 'not-live' });
    });

    it('keeps working relative to a reveal time (a scheduled speaker becomes shown at that moment)', async () => {
        db.seed('speakers', { ada: { ...speaker({ publishAt: iso(1) }), order: 0 } });
        expect(data(await listTimetable(ADMIN_TOKEN)).items.find((i) => i.id === 'ses-000000000001')?.outcome).toBe('tba');
        vi.setSystemTime(new Date(NOW.getTime() + 3_600_000));
        expect(data(await listTimetable(ADMIN_TOKEN)).items.find((i) => i.id === 'ses-000000000001')?.outcome).toBe('shown');
    });
});

const NEW_ITEM = {
    kind: 'break',
    track: 'talks',
    startTime: '2026-12-05T16:00:00+01:00',
    endTime: '2026-12-05T16:15:00+01:00',
    title: 'Coffee',
} as const;

describe('guided starts in the admin', () => {
    beforeEach(seedBasics);

    const T = (clock: string) => `2026-12-05T${clock}:00+01:00`;
    const workshop = 'ses-000000000002'; // seedBasics: Workshops, 10:15-10:45
    const longWorkshop = async () => {
        await updateTimetableItem(ADMIN_TOKEN, workshop, { startTime: T('11:30'), endTime: T('13:00') });
    };

    it('lists an item without starts as an empty list', async () => {
        expect(data(await listTimetable(ADMIN_TOKEN)).items.find((i) => i.id === workshop)?.guidedStarts).toEqual([]);
    });

    it('saves the starts in time order and returns them, and expires the cache and the page', async () => {
        await longWorkshop();
        vi.mocked(updateTag).mockClear();
        const result = await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('12:30'), T('11:30'), T('12:00')] });
        expect(data(result).items.find((i) => i.id === workshop)?.guidedStarts).toEqual([T('11:30'), T('12:00'), T('12:30')]);
        expect(db.read('timetable', workshop)?.guidedStarts).toEqual([T('11:30'), T('12:00'), T('12:30')]);
        expect(updateTag).toHaveBeenCalledWith('timetable');
        expect(revalidatePath).toHaveBeenCalledWith('/agenda');
    });

    it('clears them with an empty list or null (the field is removed)', async () => {
        await longWorkshop();
        await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('11:30')] });
        await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [] });
        expect(db.read('timetable', workshop)).not.toHaveProperty('guidedStarts');
        await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('12:00')] });
        await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: null });
        expect(db.read('timetable', workshop)).not.toHaveProperty('guidedStarts');
    });

    it('refuses starts outside the item, repeats, bad times, non-lists and too many, with readable messages, writing nothing', async () => {
        await longWorkshop();
        const before = db.writes.length;
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('11:00')] })).toEqual({ ok: false, error: 'Guided starts must fall between start time and end time.' });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('13:00')] })).toMatchObject({ ok: false });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('12:00'), T('12:00')] })).toEqual({ ok: false, error: 'Guided starts must not repeat a time.' });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: ['noon'] })).toMatchObject({ ok: false });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: 'x' as never })).toEqual({ ok: false, error: 'Guided starts must be a list of times.' });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [5] as never })).toEqual({ ok: false, error: 'Guided starts must be a list of times.' });
        const seven = ['11:30', '11:35', '11:40', '11:45', '11:50', '11:55', '12:00'].map(T);
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: seven })).toEqual({ ok: false, error: 'An item can have at most 6 guided starts.' });
        expect(db.writes.length).toBe(before);
    });

    it('refuses to move the item so that its starts fall outside it, until they are changed too', async () => {
        await longWorkshop();
        await updateTimetableItem(ADMIN_TOKEN, workshop, { guidedStarts: [T('11:30'), T('12:30')] });
        expect(await updateTimetableItem(ADMIN_TOKEN, workshop, { endTime: T('12:00') })).toEqual({ ok: false, error: 'Guided starts must fall between start time and end time.' });
        expect((await updateTimetableItem(ADMIN_TOKEN, workshop, { endTime: T('12:00'), guidedStarts: [T('11:30')] })).ok).toBe(true);
    });

    it('can be set when an item is created, and is validated like an update', async () => {
        const result = await createTimetableItem(ADMIN_TOKEN, { kind: 'session', track: 'workshops', startTime: T('14:00'), endTime: T('15:00'), title: 'Open lab', guidedStarts: [T('14:30'), T('14:00')] });
        if (!result.ok) throw new Error(result.error);
        expect(db.read('timetable', result.data.id)?.guidedStarts).toEqual([T('14:00'), T('14:30')]);
        expect(await createTimetableItem(ADMIN_TOKEN, { kind: 'session', track: 'workshops', startTime: T('14:00'), endTime: T('15:00'), title: 'Open lab', guidedStarts: [T('16:00')] })).toMatchObject({ ok: false });
        // none given: nothing stored
        const plain = await createTimetableItem(ADMIN_TOKEN, { kind: 'session', track: 'workshops', startTime: T('14:00'), endTime: T('15:00'), title: 'Plain' });
        expect(plain.ok && db.read('timetable', plain.data.id)).not.toHaveProperty('guidedStarts');
    });
});

describe('createTimetableItem', () => {
    beforeEach(seedBasics);

    it('creates the item under a new opaque session id, hidden, and returns it in the refreshed list', async () => {
        const result = await createTimetableItem(ADMIN_TOKEN, NEW_ITEM);
        if (!result.ok) throw new Error(result.error);
        const { id, timetable } = result.data;
        expect(isSessionId(id)).toBe(true);
        expect(db.read('timetable', id)).toEqual({ ...NEW_ITEM, isPublishable: false });
        expect(timetable.items.find((i) => i.id === id)).toMatchObject({ title: 'Coffee', isPublishable: false, outcome: 'omitted' });
        expect(updateTag).toHaveBeenCalledWith('timetable');
        expect(revalidatePath).toHaveBeenCalledWith('/agenda');
    });

    it('gives every item its own id', async () => {
        const ids = await Promise.all([createTimetableItem(ADMIN_TOKEN, NEW_ITEM), createTimetableItem(ADMIN_TOKEN, NEW_ITEM)]);
        const [a, b] = ids.map((r) => (r.ok ? r.data.id : ''));
        expect(a).not.toBe(b);
        expect(db.table('timetable').size).toBe(5);
    });

    it('trims text, drops empty optional fields and keeps a presenter', async () => {
        const result = await createTimetableItem(ADMIN_TOKEN, { ...NEW_ITEM, kind: 'session', title: '  ', description: ' ', speakerName: ' Ada Lovelace ' });
        if (!result.ok) throw new Error(result.error);
        expect(db.read('timetable', result.data.id)).toEqual({
            kind: 'session',
            track: 'talks',
            startTime: NEW_ITEM.startTime,
            endTime: NEW_ITEM.endTime,
            isPublishable: false,
            speakerName: 'Ada Lovelace',
        });
    });

    it('stays hidden from the public even for a live speaker, until switched on', async () => {
        const result = await createTimetableItem(ADMIN_TOKEN, { ...NEW_ITEM, kind: 'session', title: undefined, speakerName: 'Ada Lovelace', startTime: '2026-12-05T17:00:00+01:00', endTime: '2026-12-05T17:30:00+01:00' });
        if (!result.ok) throw new Error(result.error);
        expect(result.data.timetable.items.find((i) => i.id === result.data.id)).toMatchObject({ outcome: 'tba', presenter: 'live' });
    });

    it('flags an overlap instead of refusing it', async () => {
        const result = await createTimetableItem(ADMIN_TOKEN, { ...NEW_ITEM, startTime: '2026-12-05T10:30:00+01:00', endTime: '2026-12-05T10:50:00+01:00' });
        if (!result.ok) throw new Error(result.error);
        expect(result.data.timetable.items.find((i) => i.id === result.data.id)?.overlaps).toContain('ses-000000000001');
    });

    it('refuses an invalid item with a readable message and writes nothing', async () => {
        const before = db.writes.length;
        const bad = async (input: unknown) => createTimetableItem(ADMIN_TOKEN, input as never);
        expect(await bad({ ...NEW_ITEM, endTime: NEW_ITEM.startTime })).toEqual({ ok: false, error: 'End time must be after start time.' });
        expect(await bad({ ...NEW_ITEM, title: undefined })).toEqual({ ok: false, error: 'Needs a title or a speakerName.' });
        expect(await bad({ ...NEW_ITEM, startTime: '2026-12-05 16:00' })).toMatchObject({ ok: false });
        expect(await bad({ ...NEW_ITEM, kind: 'party' })).toEqual({ ok: false, error: 'Choose a type.' });
        expect(await bad({ ...NEW_ITEM, track: 'rooftop' })).toEqual({ ok: false, error: 'Choose a stage.' });
        expect(await bad({ ...NEW_ITEM, startTime: 5 })).toEqual({ ok: false, error: 'Start time must be a time.' });
        expect(await bad({ ...NEW_ITEM, title: 'x'.repeat(201) })).toEqual({ ok: false, error: 'Title is too long (max 200 characters).' });
        expect(await bad({ ...NEW_ITEM, description: 7 })).toEqual({ ok: false, error: 'Description must be text.' });
        for (const input of [null, 'x', ['a']]) expect(await bad(input)).toEqual({ ok: false, error: 'Invalid item.' });
        expect(db.writes.length).toBe(before);
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('refuses to publish on creation or to choose an id or order, so a forged request cannot', async () => {
        for (const extra of [{ isPublishable: true }, { id: 'ses-aaaaaaaaaaaa' }, { order: 1 }]) {
            const result = await createTimetableItem(ADMIN_TOKEN, { ...NEW_ITEM, ...extra } as never);
            expect(result).toEqual({ ok: false, error: `Cannot set "${Object.keys(extra)[0]}".` });
        }
        expect(db.writes).toEqual([]);
    });
});

describe('deleteTimetableItem', () => {
    beforeEach(seedBasics);

    it('removes the item, expires the cache, rebuilds /agenda and returns the list without it', async () => {
        const result = await deleteTimetableItem(ADMIN_TOKEN, 'ses-000000000002');
        expect(data(result).items.map((i) => i.id)).toEqual(['ses-000000000001', 'ses-000000000004']);
        expect(db.read('timetable', 'ses-000000000002')).toBeUndefined();
        expect(db.read('timetable', 'ses-000000000001')).toBeDefined();
        expect(updateTag).toHaveBeenCalledWith('timetable');
        expect(revalidatePath).toHaveBeenCalledWith('/agenda');
    });

    it('also removes a malformed document, so it can be cleaned up from the admin', async () => {
        db.seed('timetable', { broken: { kind: 'session' } });
        expect(data(await listTimetable(ADMIN_TOKEN)).invalid.map((i) => i.id)).toEqual(['broken']);
        expect(data(await deleteTimetableItem(ADMIN_TOKEN, 'broken')).invalid).toEqual([]);
        expect(db.read('timetable', 'broken')).toBeUndefined();
    });

    it('refuses an unknown item and ids that are not plain document ids, and writes nothing', async () => {
        expect(await deleteTimetableItem(ADMIN_TOKEN, 'nope')).toEqual({ ok: false, error: 'Item not found.' });
        for (const id of ['a/b', '../x', 'UPPER', '', 'with space', undefined as never]) {
            expect(await deleteTimetableItem(ADMIN_TOKEN, id)).toEqual({ ok: false, error: 'Invalid item.' });
        }
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('a deleted item is gone from the public agenda and the sessions API', async () => {
        const { getPublicTimetable } = await import('@/lib/timetable');
        const { getPublishedSession } = await import('@/lib/sessions');
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        db.seed('timetable', { 'ses-000000000001': { ...doc(), order: 1 } });
        expect((await getPublishedSession('ses-000000000001', NOW))?.id).toBe('ses-000000000001');

        await deleteTimetableItem(ADMIN_TOKEN, 'ses-000000000001');

        expect(await getPublishedSession('ses-000000000001', NOW)).toBeUndefined();
        expect(JSON.stringify(await getPublicTimetable(NOW))).not.toContain('Analytical Engine');
    });
});

describe('updateStageNames', () => {
    beforeEach(seedBasics);

    it('saves trimmed names with inner whitespace collapsed, keeps other settings, and expires the cache', async () => {
        db.seed('settings', { timetable: { somethingElse: 1 } });
        const result = await updateStageNames(ADMIN_TOKEN, { talks: '  Main   stage ', workshops: 'Labs', builders: 'Builders' });
        expect(data(result).stageNames).toEqual({ talks: 'Main stage', workshops: 'Labs', builders: 'Builders' });
        expect(db.read('settings', 'timetable')).toMatchObject({ somethingElse: 1, stageNames: { talks: 'Main stage' } });
        expect(updateTag).toHaveBeenCalledWith('timetable');
        expect(revalidatePath).toHaveBeenCalledWith('/agenda');
    });

    it('needs a name for every stage, and no name over the limit', async () => {
        expect(await updateStageNames(ADMIN_TOKEN, { ...DEFAULT_STAGE_NAMES, workshops: '   ' })).toEqual({ ok: false, error: 'Every stage needs a name.' });
        expect(await updateStageNames(ADMIN_TOKEN, { talks: 'x', workshops: 'y' } as never)).toEqual({ ok: false, error: 'Every stage needs a name.' });
        expect(await updateStageNames(ADMIN_TOKEN, { ...DEFAULT_STAGE_NAMES, builders: 'x'.repeat(61) })).toEqual({
            ok: false,
            error: 'Stage names can be at most 60 characters.',
        });
        expect(await updateStageNames(ADMIN_TOKEN, null as never)).toEqual({ ok: false, error: 'Invalid names.' });
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
    });
});
