import { revalidatePath, updateTag } from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { EVENT_CODE, JPEG_BASE64, NOT_AN_IMAGE_BASE64, PNG_BASE64, projectDoc, submission } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { loadProjectForEdit, submitProject, updateMyProject, withdrawMyProject } from '@/app/submit/actions';
import { isProjectId, isScreenshotId } from '@/lib/ids';
import { hashEditToken, newEditToken } from '@/lib/project-tokens';

const open = () => db.seed('settings', { submissions: { open: true } });
const projectIds = () => Array.from(db.table('projects').keys());

beforeEach(() => {
    resetDb();
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    vi.stubEnv('SUBMIT_CODE', EVENT_CODE);
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

async function submitOk(overrides: Record<string, unknown> = {}) {
    const result = await submitProject(submission(overrides));
    if (!result.ok) throw new Error(result.error);
    return result.data;
}

describe('submitProject: who may send', () => {
    it('is closed until an organizer opens it, and without an event code configured', async () => {
        expect(await submitProject(submission())).toEqual({ ok: false, error: 'Submissions are closed right now.' });
        open();
        vi.stubEnv('SUBMIT_CODE', '');
        expect(await submitProject(submission())).toEqual({ ok: false, error: 'Submissions are closed right now.' });
        expect(db.writes).toEqual([]);
    });

    it('needs the event code (any letter case, surrounding spaces ignored)', async () => {
        open();
        expect(await submitProject(submission({ code: 'wrong' }))).toEqual({ ok: false, error: 'That event code is not right. Ask an organizer.' });
        expect(await submitProject(submission({ code: '' }))).toMatchObject({ ok: false });
        expect(await submitProject(submission({ code: undefined }))).toMatchObject({ ok: false });
        expect(db.writes).toEqual([]);
        expect((await submitProject(submission({ code: `  ${EVENT_CODE.toUpperCase()} ` }))).ok).toBe(true);
    });

    it('answers a filled honeypot with a fake success and writes nothing', async () => {
        open();
        const result = await submitProject(submission({ website: 'http://spam.example' }));
        expect(result.ok).toBe(true);
        expect(db.writes).toEqual([]);
    });

    it('refuses a body that is not an object', async () => {
        open();
        for (const input of [null, 'x', ['a']]) expect(await submitProject(input as never)).toEqual({ ok: false, error: 'Invalid project.' });
    });
});

describe('submitProject: what is stored', () => {
    beforeEach(open);

    it('creates the project hidden and awaiting review, with opaque ids, the screenshot and the private email apart', async () => {
        const { id, editToken } = await submitOk();
        expect(isProjectId(id)).toBe(true);

        const project = db.read('projects', id)!;
        expect(project).toMatchObject({
            builderName: 'Ada Lovelace',
            title: 'Analytical Notes',
            githubUrl: 'https://github.com/ada/notes',
            deployUrl: 'https://notes.example.dev/app',
            deployKey: 'notes.example.dev/app',
            isPublishable: false,
            needsReview: true,
        });
        expect(isScreenshotId(String(project.screenshotId))).toBe(true);
        // The email and the token never sit on the project; only the token's hash does.
        expect(JSON.stringify(project)).not.toMatch(/ada@example|editToken"|@/);
        expect(project.editTokenHash).toBe(hashEditToken(editToken));
        expect(JSON.stringify(project)).not.toContain(editToken);

        expect(db.read('projectContacts', id)).toMatchObject({ email: 'ada@example.com' });
        expect(db.read('projectScreenshots', String(project.screenshotId))).toMatchObject({ contentType: 'image/png' });
    });

    it('works out the real image type from the bytes, whatever the browser said', async () => {
        const { id } = await submitOk({ screenshot: JPEG_BASE64 });
        expect(db.read('projectScreenshots', String(db.read('projects', id)!.screenshotId))).toMatchObject({ contentType: 'image/jpeg' });
    });

    it('does not show it publicly or expire anything yet (it is hidden)', async () => {
        await submitOk();
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('refuses what is not a screenshot: an SVG, garbage, an oversized image, nothing', async () => {
        for (const screenshot of [NOT_AN_IMAGE_BASE64, '!!!', '', undefined, Buffer.alloc(460_000, 1).toString('base64')]) {
            expect(await submitProject(submission({ screenshot })), String(screenshot).slice(0, 12)).toMatchObject({ ok: false });
        }
        expect(db.writes).toEqual([]);
    });

    it('refuses invalid text and links with a readable message, writing nothing', async () => {
        expect(await submitProject(submission({ deployUrl: 'http://x.dev' }))).toEqual({ ok: false, error: 'Live demo link must start with https://.' });
        expect(await submitProject(submission({ githubUrl: 'https://evil.dev/a/b' }))).toEqual({ ok: false, error: 'GitHub link must be on github.com.' });
        expect(await submitProject(submission({ email: 'nope' }))).toEqual({ ok: false, error: 'Enter a valid email address.' });
        expect(await submitProject(submission({ title: '' }))).toEqual({ ok: false, error: 'Project title is required.' });
        expect(db.writes).toEqual([]);
    });

    it('refuses a second project with the same live demo link (case and trailing slash ignored)', async () => {
        await submitOk();
        expect(await submitProject(submission({ builderName: 'Someone', deployUrl: 'https://Notes.Example.dev/app/' }))).toEqual({
            ok: false,
            error: 'A project with this live demo link was already submitted.',
        });
        expect(projectIds()).toHaveLength(1);
    });

    it('stops at the cap', async () => {
        const docs: Record<string, Record<string, unknown>> = {};
        for (let i = 0; i < 200; i++) docs[`prj-${String(i).padStart(12, '0')}`] = projectDoc({ deployKey: `k${i}.dev/x`, deployUrl: `https://k${i}.dev/x` });
        db.seed('projects', docs);
        expect(await submitProject(submission())).toEqual({ ok: false, error: 'We have received the maximum number of projects. Ask an organizer.' });
    });

    it('gives each project its own edit token', async () => {
        const a = await submitOk();
        const b = await submitOk({ deployUrl: 'https://other.example.dev' });
        expect(a.editToken).not.toBe(b.editToken);
        expect(a.id).not.toBe(b.id);
    });
});

describe('the edit link', () => {
    beforeEach(open);

    it('shows the owner their project with the private email, and nobody else anything', async () => {
        const { editToken } = await submitOk();
        const result = await loadProjectForEdit(editToken);
        if (!result.ok) throw new Error(result.error);
        expect(result.data).toMatchObject({ builderName: 'Ada Lovelace', email: 'ada@example.com', state: 'pending', open: true });
        expect(result.data.screenshot?.contentType).toBe('image/png');

        for (const token of [newEditToken(), 'short', '', undefined, 'a'.repeat(43)]) {
            expect(await loadProjectForEdit(token as never), String(token)).toEqual({ ok: false, error: 'This edit link is not valid.' });
        }
    });

    it('the edit page says the form is closed while the event code is unset, since saving would be refused', async () => {
        const { editToken } = await submitOk();
        vi.stubEnv('SUBMIT_CODE', '');
        const view = await loadProjectForEdit(editToken);
        expect(view.ok && view.data.open).toBe(false);
        expect(await updateMyProject(editToken, submission({ title: 'x' }))).toEqual({ ok: false, error: 'Submissions are closed right now.' });
    });

    it('an edit sends a live project back to review, hides it at once and expires the gallery', async () => {
        const { id, editToken } = await submitOk();
        db.seed('projects', { [id]: { ...db.read('projects', id), isPublishable: true, needsReview: false } });

        const result = await updateMyProject(editToken, { ...(submission() as object), title: 'Renamed', email: 'new@example.com', deployUrl: 'https://moved.example.dev' } as never);
        expect(result).toEqual({ ok: true, data: { wasLive: true } });
        expect(db.read('projects', id)).toMatchObject({ title: 'Renamed', deployUrl: 'https://moved.example.dev/', deployKey: 'moved.example.dev', isPublishable: false, needsReview: true });
        expect(db.read('projectContacts', id)).toMatchObject({ email: 'new@example.com' });
        expect(updateTag).toHaveBeenCalledWith('projects');
        expect(revalidatePath).toHaveBeenCalledWith('/projects');
    });

    it('an edit of a project that was not live expires nothing', async () => {
        const { editToken } = await submitOk();
        expect(await updateMyProject(editToken, submission({ title: 'Renamed' }))).toEqual({ ok: true, data: { wasLive: false } });
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('replaces the screenshot only when a new one is sent, under the same id', async () => {
        const { id, editToken } = await submitOk();
        const screenshotId = String(db.read('projects', id)!.screenshotId);
        await updateMyProject(editToken, submission({ screenshot: undefined }));
        expect(db.read('projectScreenshots', screenshotId)).toMatchObject({ contentType: 'image/png' });
        await updateMyProject(editToken, submission({ screenshot: JPEG_BASE64 }));
        expect(db.read('projectScreenshots', screenshotId)).toMatchObject({ contentType: 'image/jpeg' });
        expect(db.read('projects', id)!.screenshotId).toBe(screenshotId);
    });

    it('may keep its own live demo link, but not take another project’s', async () => {
        const { editToken } = await submitOk();
        await submitOk({ deployUrl: 'https://other.example.dev' });
        expect((await updateMyProject(editToken, submission({ title: 'Same link' }))).ok).toBe(true);
        expect(await updateMyProject(editToken, submission({ deployUrl: 'https://other.example.dev' }))).toEqual({
            ok: false,
            error: 'A project with this live demo link was already submitted.',
        });
    });

    it('validates an edit like a new submission, and refuses a bad link or screenshot', async () => {
        const { editToken } = await submitOk();
        expect(await updateMyProject(editToken, submission({ deployUrl: 'javascript:alert(1)' }))).toMatchObject({ ok: false });
        expect(await updateMyProject(editToken, submission({ screenshot: NOT_AN_IMAGE_BASE64 }))).toMatchObject({ ok: false });
    });

    it('cannot change or withdraw once submissions are closed', async () => {
        const { id, editToken } = await submitOk();
        db.seed('settings', { submissions: { open: false } });
        expect(await updateMyProject(editToken, submission({ title: 'Late' }))).toEqual({ ok: false, error: 'Submissions are closed right now.' });
        expect(await withdrawMyProject(editToken)).toEqual({ ok: false, error: 'Submissions are closed right now.' });
        expect(db.read('projects', id)?.title).toBe('Analytical Notes');
        // It can still be looked at, and the page can say the form is closed.
        const view = await loadProjectForEdit(editToken);
        expect(view.ok && view.data.open).toBe(false);
    });

    it('withdrawing deletes the project, its email and its screenshot, and expires the gallery when it was live', async () => {
        const { id, editToken } = await submitOk();
        const screenshotId = String(db.read('projects', id)!.screenshotId);
        db.seed('projects', { [id]: { ...db.read('projects', id), isPublishable: true } });

        expect(await withdrawMyProject(editToken)).toEqual({ ok: true, data: null });
        expect(db.read('projects', id)).toBeUndefined();
        expect(db.read('projectContacts', id)).toBeUndefined();
        expect(db.read('projectScreenshots', screenshotId)).toBeUndefined();
        expect(updateTag).toHaveBeenCalledWith('projects');
        expect(await loadProjectForEdit(editToken)).toMatchObject({ ok: false });
    });

    it('a token only ever reaches its own project', async () => {
        const a = await submitOk();
        const b = await submitOk({ deployUrl: 'https://other.example.dev' });
        await withdrawMyProject(a.editToken);
        expect(db.read('projects', b.id)).toBeDefined();
        const view = await loadProjectForEdit(b.editToken);
        expect(view.ok && view.data.id).toBe(b.id);
    });
});

describe('PNG helper sanity', () => {
    it('the fixture is a valid PNG start', () => expect(Buffer.from(PNG_BASE64, 'base64').subarray(1, 4).toString()).toBe('PNG'));
});
