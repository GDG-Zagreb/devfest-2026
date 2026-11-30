import { revalidatePath, updateTag } from 'next/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_TOKEN, db, fakeFirebaseAdmin, resetDb, signInAsAdmin, tokens } from './helpers/admin-mocks';
import { JPEG_BASE64, NOT_AN_IMAGE_BASE64, projectDoc } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import {
    deleteProject,
    exportProjectsCsv,
    getProjectScreenshot,
    listProjects,
    purgeContactEmails,
    setSubmissionsOpen,
    updateProject,
    type ProjectsAdminData,
} from '@/app/admin/project-actions';

const A = 'prj-00000000000a';
const B = 'prj-00000000000b';
const C = 'prj-00000000000c';

function seed() {
    db.seed('projects', {
        [A]: projectDoc({ title: 'Approved one', createdAt: 100, screenshotId: 'scr-00000000000a' }),
        [B]: projectDoc({ title: 'Waiting', createdAt: 200, isPublishable: false, needsReview: true, deployKey: 'b.dev/x', deployUrl: 'https://b.dev/x', screenshotId: 'scr-00000000000b' }),
        [C]: projectDoc({ title: 'Hidden', createdAt: 50, isPublishable: false, needsReview: false, deployKey: 'c.dev/x', deployUrl: 'https://c.dev/x', screenshotId: 'scr-00000000000c' }),
    });
    db.seed('projectContacts', {
        [A]: { email: 'a@example.com' },
        [B]: { email: 'b@example.com' },
        [C]: { email: 'c@example.com' },
    });
    db.seed('projectScreenshots', {
        'scr-00000000000a': { data: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]), contentType: 'image/png', updatedAt: 1 },
        'scr-00000000000b': { data: Buffer.from([1]), contentType: 'image/png', updatedAt: 1 },
        'scr-00000000000c': { data: Buffer.from([1]), contentType: 'image/png', updatedAt: 1 },
    });
}

const data = (result: { ok: true; data: ProjectsAdminData } | { ok: false; error: string }) => {
    if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
    return result.data;
};
const details = (overrides: Record<string, unknown> = {}) =>
    ({ builderName: 'Ada Lovelace', title: 'Edited title', description: 'New text.', email: 'new@example.com', githubUrl: 'https://github.com/ada/notes', deployUrl: 'https://notes.example.dev/app', ...overrides }) as never;

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00+01:00'));
    resetDb();
    signInAsAdmin(vi.stubEnv.bind(vi));
    tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
    vi.stubEnv('SUBMIT_CODE', 'code');
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    seed();
});

afterEach(() => vi.useRealTimers());

describe('who may call the project actions', () => {
    it('refuses someone who is not an organizer, and changes and reveals nothing', async () => {
        const results = await Promise.all([
            listProjects('stranger'),
            updateProject('stranger', A, { isPublishable: false }),
            deleteProject('stranger', A),
            setSubmissionsOpen('stranger', true),
            purgeContactEmails('stranger'),
            exportProjectsCsv('stranger'),
            getProjectScreenshot('stranger', A),
            listProjects(undefined as never),
        ]);
        for (const result of results) expect(result.ok).toBe(false);
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
        expect(JSON.stringify(results)).not.toContain('@example.com');
    });
});

describe('listProjects', () => {
    it('lists newest first with the private emails, the review state and the settings', async () => {
        db.seed('settings', { submissions: { open: true } });
        const out = data(await listProjects(ADMIN_TOKEN));
        expect(out.projects.map((p) => [p.title, p.email, p.isPublishable, p.needsReview])).toEqual([
            ['Waiting', 'b@example.com', false, true],
            ['Approved one', 'a@example.com', true, false],
            ['Hidden', 'c@example.com', false, false],
        ]);
        expect(out).toMatchObject({ submissionsOpen: true, codeConfigured: true, max: 200 });
    });

    it('is closed by default, flags a missing event code, and shows a deleted email as null', async () => {
        vi.stubEnv('SUBMIT_CODE', '');
        db.table('projectContacts').delete(A);
        const out = data(await listProjects(ADMIN_TOKEN));
        expect(out).toMatchObject({ submissionsOpen: false, codeConfigured: false });
        expect(out.projects.find((p) => p.id === A)?.email).toBeNull();
    });

    it('lists a hand-edited document with the reason the site would not show it', async () => {
        db.seed('projects', { [C]: { ...db.read('projects', C), deployUrl: 'javascript:alert(1)' } });
        const out = data(await listProjects(ADMIN_TOKEN));
        expect(out.projects.find((p) => p.id === C)?.problem).toMatch(/https/);
        expect(out.projects.find((p) => p.id === A)?.problem).toBeNull();
    });
});

describe('updateProject: approve and hide', () => {
    it('approving clears "needs review", versions the screenshot URL, and expires the gallery', async () => {
        const out = data(await updateProject(ADMIN_TOKEN, B, { isPublishable: true, expectedUpdatedAt: 2000 }));
        expect(out.projects.find((p) => p.id === B)).toMatchObject({ isPublishable: true, needsReview: false });
        expect(db.read('projects', B)).toMatchObject({ isPublishable: true, needsReview: false, updatedAt: Date.now() });
        expect(updateTag).toHaveBeenCalledWith('projects');
        expect(revalidatePath).toHaveBeenCalledWith('/projects');
    });

    it('hiding keeps the review mark as it was, and expires the gallery', async () => {
        await updateProject(ADMIN_TOKEN, A, { isPublishable: false });
        expect(db.read('projects', A)).toMatchObject({ isPublishable: false, needsReview: false });
        expect(updateTag).toHaveBeenCalledWith('projects');
    });

    it('refuses to approve a project whose stored link is not valid, until it is fixed', async () => {
        db.seed('projects', { [B]: { ...db.read('projects', B), deployUrl: 'http://not-secure.dev' } });
        expect(await updateProject(ADMIN_TOKEN, B, { isPublishable: true, expectedUpdatedAt: 2000 })).toEqual({ ok: false, error: 'Live demo link must start with https://.' });
        expect(db.read('projects', B)?.isPublishable).toBe(false);
        expect((await updateProject(ADMIN_TOKEN, B, { details: details({ deployUrl: 'https://fixed.example.dev' }), isPublishable: true, expectedUpdatedAt: 2000 })).ok).toBe(true);
        expect(db.read('projects', B)).toMatchObject({ isPublishable: true, deployUrl: 'https://fixed.example.dev/' });
    });
});

describe('updateProject: approving what was reviewed', () => {
    it('lists the version of each project (updatedAt) so the approval can name it', async () => {
        const out = data(await listProjects(ADMIN_TOKEN));
        expect(out.projects.find((p) => p.id === B)?.updatedAt).toBe(2000);
    });

    it('refuses to approve a project that was edited after the organizer loaded it, and leaves it hidden', async () => {
        const reviewed = data(await listProjects(ADMIN_TOKEN)).projects.find((p) => p.id === B)!;
        // The attendee swaps the link through their edit link before the organizer clicks.
        db.seed('projects', { [B]: { ...db.read('projects', B), deployUrl: 'https://swapped.example.dev/', deployKey: 'swapped.example.dev', updatedAt: 3000 } });

        const stale = await updateProject(ADMIN_TOKEN, B, { isPublishable: true, expectedUpdatedAt: reviewed.updatedAt });
        expect(stale).toEqual({ ok: false, error: 'This project was changed since you opened it. The list was refreshed: review it again, then approve.' });
        expect(db.read('projects', B)).toMatchObject({ isPublishable: false, needsReview: true, deployUrl: 'https://swapped.example.dev/' });
        expect(updateTag).not.toHaveBeenCalled();

        // After looking at the new version, approving it works.
        const fresh = data(await listProjects(ADMIN_TOKEN)).projects.find((p) => p.id === B)!;
        expect((await updateProject(ADMIN_TOKEN, B, { isPublishable: true, expectedUpdatedAt: fresh.updatedAt })).ok).toBe(true);
    });

    it('refuses an approval that does not say which version it reviewed', async () => {
        expect(await updateProject(ADMIN_TOKEN, B, { isPublishable: true })).toMatchObject({ ok: false });
        expect(await updateProject(ADMIN_TOKEN, B, { isPublishable: true, expectedUpdatedAt: 1 })).toMatchObject({ ok: false });
        expect(db.read('projects', B)?.isPublishable).toBe(false);
    });

    it('hiding never needs it (it is always safe to take something down)', async () => {
        expect((await updateProject(ADMIN_TOKEN, A, { isPublishable: false })).ok).toBe(true);
    });
});

describe('updateProject: details', () => {
    it('replaces the details and the private email, keeps visibility, and refreshes the duplicate check key', async () => {
        const out = data(await updateProject(ADMIN_TOKEN, A, { details: details({ deployUrl: 'https://Moved.Example.dev/x/' }) }));
        expect(out.projects.find((p) => p.id === A)).toMatchObject({ title: 'Edited title', email: 'new@example.com', isPublishable: true });
        expect(db.read('projects', A)).toMatchObject({ deployUrl: 'https://moved.example.dev/x/', deployKey: 'moved.example.dev/x' });
        expect(updateTag).toHaveBeenCalledWith('projects');
    });

    it('replaces the screenshot only when one is sent, under its own id', async () => {
        await updateProject(ADMIN_TOKEN, A, { details: details() });
        expect(db.read('projectScreenshots', 'scr-00000000000a')).toMatchObject({ contentType: 'image/png' });
        await updateProject(ADMIN_TOKEN, A, { details: details({ screenshot: JPEG_BASE64 }) });
        expect(db.read('projectScreenshots', 'scr-00000000000a')).toMatchObject({ contentType: 'image/jpeg' });
    });

    it('validates like the submit form, with the same messages, and writes nothing on a problem', async () => {
        const before = db.writes.length;
        expect(await updateProject(ADMIN_TOKEN, A, { details: details({ githubUrl: 'https://evil.dev/a/b' }) })).toEqual({ ok: false, error: 'GitHub link must be on github.com.' });
        expect(await updateProject(ADMIN_TOKEN, A, { details: details({ email: 'nope' }) })).toEqual({ ok: false, error: 'Enter a valid email address.' });
        expect(await updateProject(ADMIN_TOKEN, A, { details: details({ screenshot: NOT_AN_IMAGE_BASE64 }) })).toMatchObject({ ok: false });
        expect(await updateProject(ADMIN_TOKEN, A, { details: details({ deployUrl: 'https://b.dev/x/' }) })).toEqual({ ok: false, error: 'A project with this live demo link was already submitted.' });
        expect(db.writes.length).toBe(before);
    });

    it('refuses unknown fields, an empty change, bad ids and unknown projects', async () => {
        expect(await updateProject(ADMIN_TOKEN, A, { editTokenHash: 'x' } as never)).toEqual({ ok: false, error: 'Cannot change "editTokenHash".' });
        expect(await updateProject(ADMIN_TOKEN, A, {})).toEqual({ ok: false, error: 'Nothing to change.' });
        expect(await updateProject(ADMIN_TOKEN, A, { isPublishable: 'yes' } as never)).toEqual({ ok: false, error: 'Published must be on or off.' });
        expect(await updateProject(ADMIN_TOKEN, A, null as never)).toEqual({ ok: false, error: 'Invalid change.' });
        for (const id of ['../x', 'speaker', '', 'prj-xyz']) expect(await updateProject(ADMIN_TOKEN, id, { isPublishable: true, expectedUpdatedAt: 2000 })).toEqual({ ok: false, error: 'Invalid project.' });
        expect(await updateProject(ADMIN_TOKEN, 'prj-0000000000ff', { isPublishable: true, expectedUpdatedAt: 2000 })).toEqual({ ok: false, error: 'Project not found.' });
    });
});

describe('deleteProject', () => {
    it('removes the project, its email and its screenshot, and expires the gallery', async () => {
        const out = data(await deleteProject(ADMIN_TOKEN, A));
        expect(out.projects.map((p) => p.id)).not.toContain(A);
        expect(db.read('projects', A)).toBeUndefined();
        expect(db.read('projectContacts', A)).toBeUndefined();
        expect(db.read('projectScreenshots', 'scr-00000000000a')).toBeUndefined();
        expect(db.read('projects', B)).toBeDefined();
        expect(updateTag).toHaveBeenCalledWith('projects');
    });

    it('refuses an unknown project or a bad id', async () => {
        expect(await deleteProject(ADMIN_TOKEN, 'prj-0000000000ff')).toEqual({ ok: false, error: 'Project not found.' });
        expect(await deleteProject(ADMIN_TOKEN, '../x')).toEqual({ ok: false, error: 'Invalid project.' });
    });
});

describe('submissions switch', () => {
    it('opens and closes /submit and keeps other settings', async () => {
        db.seed('settings', { submissions: { note: 'keep' } });
        expect(data(await setSubmissionsOpen(ADMIN_TOKEN, true)).submissionsOpen).toBe(true);
        // The public pages cache the flag briefly, so the switch must expire it.
        expect(updateTag).toHaveBeenCalledWith('submissions');
        expect(db.read('settings', 'submissions')).toEqual({ note: 'keep', open: true });
        expect(data(await setSubmissionsOpen(ADMIN_TOKEN, false)).submissionsOpen).toBe(false);
        expect(await setSubmissionsOpen(ADMIN_TOKEN, 'yes' as never)).toEqual({ ok: false, error: 'Open must be on or off.' });
    });
});

describe('purgeContactEmails', () => {
    it('deletes every email and nothing else', async () => {
        const result = await purgeContactEmails(ADMIN_TOKEN);
        if (!result.ok) throw new Error(result.error);
        expect(result.data.deleted).toBe(3);
        expect(result.data.data.projects.every((p) => p.email === null)).toBe(true);
        expect(db.table('projectContacts').size).toBe(0);
        expect(db.table('projects').size).toBe(3);
        expect(db.table('projectScreenshots').size).toBe(3);
    });

    it('handles more than one batch of emails', async () => {
        const many: Record<string, Record<string, unknown>> = {};
        for (let i = 0; i < 450; i++) many[`prj-${String(i).padStart(12, '0')}`] = { email: `x${i}@example.com` };
        db.seed('projectContacts', many);
        const result = await purgeContactEmails(ADMIN_TOKEN);
        expect(result.ok && result.data.deleted).toBe(453);
        expect(db.table('projectContacts').size).toBe(0);
    });
});

describe('exportProjectsCsv', () => {
    it('has a header and one quoted row per project, oldest first, with the email and status', async () => {
        const result = await exportProjectsCsv(ADMIN_TOKEN);
        if (!result.ok) throw new Error(result.error);
        const lines = result.data.split('\r\n');
        expect(lines[0]).toBe('"Project ID","Title","Builder","Email","GitHub","Live demo","Description","Status"');
        expect(lines).toHaveLength(4);
        expect(lines[1]).toContain('"Hidden"');
        expect(lines[1]).toContain('"c@example.com"');
        expect(lines[1]).toContain('"hidden"');
        expect(lines[2]).toContain('"live"');
        expect(lines[3]).toContain('"needs review"');
    });

    it('doubles quotes and defuses spreadsheet formulas', async () => {
        db.seed('projects', { [A]: { ...db.read('projects', A), title: '=HYPERLINK("http://evil")', builderName: 'Say "hi", ok' } });
        const result = await exportProjectsCsv(ADMIN_TOKEN);
        if (!result.ok) throw new Error(result.error);
        expect(result.data).toContain(`"'=HYPERLINK(""http://evil"")"`);
        expect(result.data).toContain('"Say ""hi"", ok"');
    });

    it('leaves the email empty after the purge', async () => {
        await purgeContactEmails(ADMIN_TOKEN);
        const result = await exportProjectsCsv(ADMIN_TOKEN);
        expect(result.ok && result.data).not.toContain('@example.com');
    });
});

describe('getProjectScreenshot', () => {
    it('returns the image of any project, including one in review', async () => {
        const result = await getProjectScreenshot(ADMIN_TOKEN, A);
        expect(result.ok && result.data?.contentType).toBe('image/png');
        expect((await getProjectScreenshot(ADMIN_TOKEN, B)).ok).toBe(true);
        expect(await getProjectScreenshot(ADMIN_TOKEN, 'prj-0000000000ff')).toEqual({ ok: true, data: null });
        expect(await getProjectScreenshot(ADMIN_TOKEN, '../x')).toEqual({ ok: false, error: 'Invalid project.' });
    });
});
