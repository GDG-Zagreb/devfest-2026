import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { projectDoc } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { GET, OPTIONS } from '@/app/api/project-screenshots/[id]/route';

const request = (path: string) => new NextRequest(`http://localhost${path}`);
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const IMAGE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeEach(() => {
    resetDb();
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.seed('projects', {
        'prj-000000000001': projectDoc({ screenshotId: 'scr-000000000001' }),
        'prj-000000000002': projectDoc({ screenshotId: 'scr-000000000002', isPublishable: false, deployKey: 'b' }),
    });
    db.seed('projectScreenshots', {
        'scr-000000000001': { data: IMAGE, contentType: 'image/png', updatedAt: 1 },
        'scr-000000000002': { data: IMAGE, contentType: 'image/png', updatedAt: 1 },
    });
});

describe('GET /api/project-screenshots/{id}', () => {
    it('serves the screenshot of an approved project, as the stored type, nosniff, cacheable, with open CORS', async () => {
        const response = await GET(request('/api/project-screenshots/scr-000000000001?v=2000'), context('scr-000000000001'));
        expect(response.status).toBe(200);
        expect(response.headers.get('Content-Type')).toBe('image/png');
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
        expect(response.headers.get('Cache-Control')).toContain('max-age=3600');
        expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(Buffer.from(await response.arrayBuffer())).toEqual(IMAGE);
    });

    it('does not serve a project that is in review, and the answer is the same as for an unknown id', async () => {
        const hidden = await GET(request('/api/project-screenshots/scr-000000000002'), context('scr-000000000002'));
        const unknown = await GET(request('/api/project-screenshots/scr-0000000000ff'), context('scr-0000000000ff'));
        for (const response of [hidden, unknown]) {
            expect(response.status).toBe(404);
            expect(await response.json()).toEqual({ error: 'Screenshot not found' });
            expect(response.headers.get('Cache-Control')).toBe('no-store');
            expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
        }
    });

    it('refuses ids that are not screenshot ids, before touching the database', async () => {
        const spy = vi.spyOn(db, 'collection');
        for (const id of ['../x', 'img-000000000001', 'scr-xyz', 'SCR-000000000001', '']) {
            expect((await GET(request(`/api/project-screenshots/${id}`), context(id))).status, id).toBe(404);
        }
        expect(spy).not.toHaveBeenCalled();
    });

    it('is a 404, not an error, when the image document is missing or Firestore is down', async () => {
        db.table('projectScreenshots').delete('scr-000000000001');
        expect((await GET(request('/x'), context('scr-000000000001'))).status).toBe(404);

        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect((await GET(request('/x'), context('scr-000000000001'))).status).toBe(404);
    });

    it('answers the CORS preflight', () => {
        expect(OPTIONS().status).toBe(204);
    });
});
