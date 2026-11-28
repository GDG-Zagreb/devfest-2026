import { describe, expect, it, vi } from 'vitest';

import type { SpeakerRecord } from '@/lib/speakers';
import { HOUR, iso, NOW, speaker } from './helpers/fixtures';

// The Sessions API reads json/sessions.json and the speaker records. Both are replaced here so every rule can be
// exercised with data the test controls.
const state = vi.hoisted(() => ({
    sessions: [] as unknown[],
    /** What `getSpeakerRecords()` returns (the "Firestore" data). */
    speakers: [] as unknown[],
    /** What `speakerSeed` is (checked when lib/sessions.ts is imported). */
    seed: [] as unknown[],
}));

vi.mock('@/json/sessions.json', () => ({
    default: {
        event: { name: 'Test Fest', date: '2026-12-05', timezone: 'Europe/Zagreb' },
        get sessions() {
            return state.sessions;
        },
    },
}));

vi.mock('@/lib/speakers', async () => {
    const actual = await vi.importActual<typeof import('@/lib/speakers')>('@/lib/speakers');
    return {
        ...actual,
        // A getter, so each fresh import of lib/sessions.ts (see load) sees the seed of its own scenario.
        get speakerSeed() {
            return state.seed;
        },
        getSpeakerRecords: async () => state.speakers,
    };
});

const schedule = { room: 'Main Hall', startTime: '2026-12-05T10:00:00+01:00', endTime: '2026-12-05T10:30:00+01:00' };

type Sessions = typeof import('@/lib/sessions');

/**
 * lib/sessions.ts validates sessions.json when it is imported and keeps the records in module scope, so every
 * scenario imports a fresh copy. `loaded` is what Firestore returns; `seed` defaults to the same list.
 */
async function load(sessions: unknown[], loaded: SpeakerRecord[], seed: SpeakerRecord[] = loaded): Promise<Sessions> {
    state.sessions = sessions;
    state.speakers = loaded;
    state.seed = seed;
    vi.resetModules();
    return import('@/lib/sessions');
}

describe('Sessions API visibility', () => {
    it('shows a scheduled session of a live speaker, with title and description from the talk', async () => {
        const api = await load([{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'], ...schedule }], [speaker()]);
        const [session] = await api.getPublishedSessions(undefined, NOW);
        expect(session).toMatchObject({
            id: 'talk-01',
            type: 'talk',
            title: 'Notes on the Analytical Engine',
            description: 'A talk about programs.',
            room: 'Main Hall',
            presenters: [{ name: 'Ada Lovelace', company: 'Engine Co.' }],
        });
        expect(session.presenters[0].photoUrl).toMatch(/^https?:\/\/.+\/speaker-photos\/2026\/ada\.jpg$/);
    });

    it('hides a session of an embargoed speaker, and its direct URL answers "not found" too', async () => {
        const api = await load([{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'], ...schedule }], [speaker({ isPublishable: false })]);
        expect(await api.getPublishedSessions(undefined, NOW)).toEqual([]);
        expect(await api.getPublishedSession('talk-01', NOW)).toBeUndefined();
    });

    it('hides a session until the speaker reveal time, then shows it', async () => {
        const api = await load([{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'], ...schedule }], [speaker({ publishAt: iso(2) })]);
        expect(await api.getPublishedSessions(undefined, NOW)).toEqual([]);
        expect(await api.getPublishedSessions(undefined, new Date(NOW.getTime() + 2 * HOUR))).toHaveLength(1);
    });

    it('hides a session that has no room and times yet', async () => {
        const api = await load([{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'] }], [speaker()]);
        expect(await api.getPublishedSessions(undefined, NOW)).toEqual([]);
        expect(await api.getPublishedSession('talk-01', NOW)).toBeUndefined();
    });

    it('lists only live presenters of a shared session', async () => {
        const api = await load(
            [{ id: 'ws-01', type: 'workshop', speakers: ['Ada Lovelace', 'Grace Hopper'], ...schedule }],
            [speaker(), speaker({ speakerName: 'Grace Hopper', isPublishable: false })]
        );
        const [session] = await api.getPublishedSessions(undefined, NOW);
        expect(session.presenters.map((p) => p.name)).toEqual(['Ada Lovelace']);
    });

    it('does not leak an embargoed first speaker talk through default title and description', async () => {
        const api = await load(
            [{ id: 'ws-01', type: 'workshop', speakers: ['Grace Hopper', 'Ada Lovelace'], ...schedule }],
            [speaker({ speakerName: 'Grace Hopper', name: 'Secret', info: 'Secret info', isPublishable: false }), speaker()]
        );
        expect(await api.getPublishedSessions(undefined, NOW)).toEqual([]);
    });

    it('may show such a session when it sets its own title and description', async () => {
        const api = await load(
            [{ id: 'ws-01', type: 'workshop', title: 'Own title', description: 'Own text', speakers: ['Grace Hopper', 'Ada Lovelace'], ...schedule }],
            [speaker({ speakerName: 'Grace Hopper', name: 'Secret', isPublishable: false }), speaker()]
        );
        const [session] = await api.getPublishedSessions(undefined, NOW);
        expect(session).toMatchObject({ title: 'Own title', description: 'Own text' });
        expect(JSON.stringify(session)).not.toContain('Secret');
    });

    it('filters by type and sorts by start time, then id', async () => {
        const at = (hour: string) => ({ room: 'R', startTime: `2026-12-05T${hour}:00+01:00`, endTime: `2026-12-05T${hour.slice(0, 2)}:59:00+01:00` });
        const api = await load(
            [
                { id: 'b', type: 'talk', speakers: ['Ada Lovelace'], ...at('11:00') },
                { id: 'c', type: 'workshop', speakers: ['Ada Lovelace'], ...at('10:00') },
                { id: 'a', type: 'talk', speakers: ['Ada Lovelace'], ...at('11:00') },
            ],
            [speaker()]
        );
        expect((await api.getPublishedSessions(undefined, NOW)).map((s) => s.id)).toEqual(['c', 'a', 'b']);
        expect((await api.getPublishedSessions('talk', NOW)).map((s) => s.id)).toEqual(['a', 'b']);
    });

    it('unknown ids are undefined', async () => {
        const api = await load([{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'], ...schedule }], [speaker()]);
        expect(await api.getPublishedSession('nope', NOW)).toBeUndefined();
        expect((await api.getPublishedSession('talk-01', NOW))?.id).toBe('talk-01');
    });
});

describe('Sessions API data validation', () => {
    const base = { type: 'talk', speakers: ['Ada Lovelace'], ...schedule };

    it('refuses a loaded speaker list with duplicate names (bad data must not be served silently)', async () => {
        const api = await load([], [speaker(), speaker()], []);
        await expect(api.getPublishedSessions(undefined, NOW)).rejects.toThrow(/duplicate speakerName/);
    });

    // sessions.json is checked when the module is imported, so bad data fails the build rather than the request.
    it.each([
        ['a session that names a speaker who does not exist', [{ id: 'talk-01', ...base, speakers: ['Ghost'] }], /unknown speaker "Ghost"/],
        ['a half-filled schedule', [{ id: 'talk-01', type: 'talk', speakers: ['Ada Lovelace'], room: 'R' }], /must all be set, or all omitted/],
        ['a time without an offset', [{ id: 'talk-01', ...base, startTime: '2026-12-05T10:00:00' }], /startTime must be ISO 8601/],
        ['an end before the start', [{ id: 'talk-01', ...base, endTime: schedule.startTime }], /endTime must be after startTime/],
        ['a duplicate id', [{ id: 'a', ...base }, { id: 'a', ...base }], /duplicate id/],
        ['a malformed id', [{ id: 'Bad Id', ...base }], /id must be lowercase/],
        ['an unknown type', [{ id: 'a', ...base, type: 'panel' }], /type must be one of/],
        ['a session without speakers', [{ id: 'a', ...base, speakers: [] }], /at least one speaker/],
    ])('refuses %s', async (_name, sessions, message) => {
        await expect(load(sessions, [speaker()])).rejects.toThrow(message);
    });
});

describe('isSessionType', () => {
    it('accepts talk and workshop only (Pitch is a speaker type, not a Sessions API type)', async () => {
        const { isSessionType } = await load([], []);
        expect(isSessionType('talk')).toBe(true);
        expect(isSessionType('workshop')).toBe(true);
        expect(isSessionType('pitch')).toBe(false);
        expect(isSessionType('Talk')).toBe(false);
    });
});
