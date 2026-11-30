import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { projectDoc } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { eventCodeConfigured, getPublicProjects, getSubmissionsOpen, toPublicProject } from '@/lib/projects';

describe('toPublicProject: what may be shown', () => {
    it('shows an approved project, with the screenshot URL versioned by its last change', () => {
        expect(toPublicProject('prj-0123456789ab', projectDoc())).toEqual({
            id: 'prj-0123456789ab',
            builderName: 'Ada Lovelace',
            title: 'Analytical Notes',
            description: 'A tool that turns notes into programs.',
            githubUrl: 'https://github.com/ada/notes',
            deployUrl: 'https://notes.example.dev/app',
            screenshotUrl: '/api/project-screenshots/scr-0123456789ab?v=2000',
        });
    });

    it('copies fields one by one: nothing private on the document can reach a page', () => {
        const out = JSON.stringify(toPublicProject('prj-0123456789ab', projectDoc({ email: 'ada@example.com', editTokenHash: 'secret-hash', needsReview: true })));
        expect(out).not.toMatch(/secret-hash|ada@example\.com|editTokenHash|needsReview|deployKey/);
    });

    it('hides a project that is not approved', () => {
        expect(toPublicProject('prj-0123456789ab', projectDoc({ isPublishable: false }))).toBeNull();
        expect(toPublicProject('prj-0123456789ab', projectDoc({ isPublishable: 'yes' }))).toBeNull();
    });

    it('drops a hand-edited document with a bad link or screenshot id, instead of putting it on a page', () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        for (const bad of [
            { deployUrl: 'javascript:alert(1)' },
            { deployUrl: 'http://notes.example.dev' },
            { githubUrl: 'https://evil.dev/ada/notes' },
            { title: '' },
            { screenshotId: '../etc/passwd' },
            { screenshotId: undefined },
        ]) {
            expect(toPublicProject('prj-0123456789ab', projectDoc(bad)), JSON.stringify(bad)).toBeNull();
        }
    });
});

describe('getPublicProjects', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('lists approved projects only, oldest submission first', async () => {
        db.seed('projects', {
            'prj-000000000002': projectDoc({ title: 'Second', createdAt: 200, deployKey: 'b' }),
            'prj-000000000001': projectDoc({ title: 'First', createdAt: 100, deployKey: 'a' }),
            'prj-000000000003': projectDoc({ title: 'Hidden', isPublishable: false }),
        });
        expect((await getPublicProjects()).map((p) => p.title)).toEqual(['First', 'Second']);
    });

    it('is empty when Firestore is not configured, and when it fails (fail closed)', async () => {
        db.seed('projects', { 'prj-000000000001': projectDoc() });
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getPublicProjects()).toEqual([]);

        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        expect(await getPublicProjects()).toEqual([]);
    });
});

describe('getSubmissionsOpen', () => {
    beforeEach(() => {
        resetDb();
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    });

    it('is closed until an organizer opens it', async () => {
        expect(await getSubmissionsOpen()).toBe(false);
        db.seed('settings', { submissions: { open: true } });
        expect(await getSubmissionsOpen()).toBe(true);
        db.seed('settings', { submissions: { open: 'true' } });
        expect(await getSubmissionsOpen()).toBe(false);
    });

    it('is closed when the setting cannot be read', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {});
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getSubmissionsOpen()).toBe(false);
    });
});

describe('eventCodeConfigured', () => {
    it('needs a non-empty SUBMIT_CODE', () => {
        vi.stubEnv('SUBMIT_CODE', '');
        expect(eventCodeConfigured()).toBe(false);
        vi.stubEnv('SUBMIT_CODE', '   ');
        expect(eventCodeConfigured()).toBe(false);
        vi.stubEnv('SUBMIT_CODE', 'x');
        expect(eventCodeConfigured()).toBe(true);
    });
});
