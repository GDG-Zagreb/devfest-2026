import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { itemDoc, speaker } from './helpers/fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { GET as getPhoto } from '@/app/api/speaker-photos/[id]/route';
import { GET as getSession } from '@/app/api/sessions/[id]/route';
import { GET as listSessions, OPTIONS } from '@/app/api/sessions/route';

// The routes use the real clock; the speakers below are live "now" without any schedule.
const request = (path: string) => new NextRequest(`http://localhost${path}`);
const context = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
    resetDb();
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.seed('timetable', {
        'ses-000000000001': { ...itemDoc(), order: 1 },
        'ses-000000000002': { ...itemDoc({ track: 'workshops', speakerName: 'Grace Hopper' }), order: 2 },
    });
    db.seed('speakers', {
        ada: { ...speaker(), order: 0 },
        grace: { ...speaker({ speakerName: 'Grace Hopper', type: 'Workshop', isPublishable: false }), order: 1 },
    });
});

describe('GET /api/sessions', () => {
    it('returns the event and the visible sessions, with open CORS and a short cache', async () => {
        const response = await listSessions(request('/api/sessions'));
        const body = await response.json();

        expect(response.status).toBe(200);
        expect(body.event).toEqual({ name: 'GDG DevFest Croatia 2026', date: '2026-12-05', timezone: 'Europe/Zagreb' });
        // Grace is embargoed, so her workshop is not in the list.
        expect(body.sessions.map((s: { id: string }) => s.id)).toEqual(['ses-000000000001']);
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(response.headers.get('Cache-Control')).toContain('s-maxage=60');
    });

    it('filters by type, case-insensitively', async () => {
        for (const type of ['talk', 'TALK']) {
            const body = await (await listSessions(request(`/api/sessions?type=${type}`))).json();
            expect(body.sessions).toHaveLength(1);
        }
        expect((await (await listSessions(request('/api/sessions?type=pitch'))).json()).sessions).toEqual([]);
    });

    it('answers 400 with the valid types for an unknown type', async () => {
        const response = await listSessions(request('/api/sessions?type=keynote'));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "Invalid type. Use 'talk', 'workshop' or 'pitch'." });
    });

    it('answers 200 with an empty list, not an error, when Firestore is down', async () => {
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        const response = await listSessions(request('/api/sessions'));
        expect(response.status).toBe(200);
        expect((await response.json()).sessions).toEqual([]);
    });

    it('answers the CORS preflight', () => {
        const response = OPTIONS();
        expect(response.status).toBe(204);
        expect(response.headers.get('Access-Control-Allow-Methods')).toContain('GET');
    });
});

describe('GET /api/sessions/{id}', () => {
    it('returns the session itself without the event wrapper', async () => {
        const response = await getSession(request('/api/sessions/ses-000000000001'), context('ses-000000000001'));
        expect(response.status).toBe(200);
        const body = await response.json();
        expect(body).toMatchObject({ id: 'ses-000000000001', type: 'talk', room: 'Talks' });
        expect(body).not.toHaveProperty('event');
    });

    it('answers the same 404 for an unknown id and for an embargoed session', async () => {
        const unknown = await getSession(request('/api/sessions/nope'), context('nope'));
        const embargoed = await getSession(request('/api/sessions/ses-000000000002'), context('ses-000000000002'));
        expect(unknown.status).toBe(404);
        expect(embargoed.status).toBe(404);
        expect(await embargoed.json()).toEqual(await unknown.json());
    });
});

describe('GET /api/speaker-photos/{id}', () => {
    const photo = (id: string) => ({ data: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg', updatedAt: 1, id });

    beforeEach(() => {
        db.seed('speakers', {
            ada: { ...speaker({ imgSrc: '/api/speaker-photos/ada?v=1' }), order: 0 },
            grace: { ...speaker({ speakerName: 'Grace Hopper', isPublishable: false, imgSrc: '/api/speaker-photos/grace?v=1' }), order: 1 },
        });
        db.seed('speakerPhotos', { ada: photo('ada'), grace: photo('grace') });
    });

    it('serves the photo of a live speaker', async () => {
        const response = await getPhoto(request('/api/speaker-photos/ada'), context('ada'));
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toBe('image/jpeg');
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    });

    it('answers the same 404 for an embargoed speaker, an unknown id and an unsafe id', async () => {
        const statuses = await Promise.all(
            ['grace', 'nobody', '..%2Fsecret', 'A_B'].map(async (id) => (await getPhoto(request(`/api/speaker-photos/${id}`), context(id))).status)
        );
        expect(statuses).toEqual([404, 404, 404, 404]);
    });

    it('404s are JSON like every other API error, uncached, and identical for embargoed and unknown', async () => {
        const hidden = await getPhoto(request('/api/speaker-photos/grace'), context('grace'));
        const unknown = await getPhoto(request('/api/speaker-photos/nobody'), context('nobody'));
        expect(hidden.headers.get('Content-Type')).toMatch(/application\/json/);
        expect(hidden.headers.get('Cache-Control')).toBe('no-store');
        expect(hidden.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(await hidden.json()).toEqual({ error: 'Photo not found' });
        expect(await unknown.json()).toEqual({ error: 'Photo not found' });
    });
});
