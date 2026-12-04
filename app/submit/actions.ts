'use server';

import { revalidatePath, updateTag } from 'next/cache';

import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { newProjectId, newScreenshotId } from '@/lib/ids';
import { MAX_PROJECTS } from '@/lib/project-constants';
import { decodeScreenshot } from '@/lib/project-screenshot';
import { CONTACTS, PROJECTS, SCREENSHOTS, deployUrlTaken, removeProject } from '@/lib/project-store';
import { hashEditToken, isEditToken, newEditToken, secretsMatch } from '@/lib/project-tokens';
import { ProjectInputError, cleanProjectInput, deployKey, type ProjectInput } from '@/lib/project-validation';
import { PROJECTS_CACHE_TAG, eventCodeConfigured, getSubmissionsOpen } from '@/lib/projects';
import { LEADERBOARD_CACHE_TAG } from '@/lib/scoring';

/**
 * Public actions of /submit: anyone with the event code may send a project, and the holder of a project's private
 * edit link may change or withdraw it. These are the site's only unauthenticated writes, so everything is checked
 * here, never in the browser:
 *  - the form is closed unless an organizer opened it in /admin AND SUBMIT_CODE is set;
 *  - the event code is compared in constant time;
 *  - a filled-in honeypot field (invisible to people) is answered with a fake success and writes nothing;
 *  - the number of projects is capped, deploy links must be unique, text and links are validated, the screenshot is
 *    identified from its bytes;
 *  - a new project starts hidden, and the edit link is stored as a hash only;
 *  - an edit sends the project back to review, so it cannot be approved and then pointed somewhere else.
 * Messages are written for the attendee; anything unexpected is logged and shown as a generic failure.
 */

export type SubmitResult<T> = { ok: true; data: T } | { ok: false; error: string };

export type SubmitInput = ProjectInput & {
    /** The event code announced at the venue. */
    code: string;
    /** The screenshot as base64 (already shrunk in the browser). */
    screenshot: string;
    /** Honeypot: real people never see or fill it. */
    website?: string;
};

export type EditableProject = ProjectInput & {
    id: string;
    /** `live` is on /projects now; `pending` is waiting for (or back in) review. */
    state: 'live' | 'pending';
    /** Whether the form still accepts changes. */
    open: boolean;
    screenshot: { contentType: string; base64: string } | null;
};

const CLOSED = 'Submissions are closed right now.';
const BAD_LINK = 'This edit link is not valid.';
const normalizeCode = (value: string) => value.trim().toLowerCase();

async function run<T>(work: () => Promise<T>): Promise<SubmitResult<T>> {
    try {
        return { ok: true, data: await work() };
    } catch (error) {
        if (error instanceof ProjectInputError) return { ok: false, error: error.message };
        console.error('Project submission failed:', error);
        return { ok: false, error: 'Something went wrong. Try again.' };
    }
}

async function assertOpen() {
    if (!isFirestoreConfigured() || !eventCodeConfigured() || !(await getSubmissionsOpen())) throw new ProjectInputError(CLOSED);
}

/** Sends a new project. Resolves to the project id and its private edit token, which is shown once and never stored. */
export async function submitProject(input: SubmitInput): Promise<SubmitResult<{ id: string; editToken: string }>> {
    return run(async () => {
        if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new ProjectInputError('Invalid project.');
        // A bot that fills the hidden field is told it worked, so it does not retry, and nothing is written.
        if (typeof input.website === 'string' && input.website.trim() !== '') return { id: 'prj-000000000000', editToken: newEditToken() };

        await assertOpen();
        if (typeof input.code !== 'string' || !secretsMatch(normalizeCode(input.code), normalizeCode(process.env.SUBMIT_CODE ?? ''))) {
            throw new ProjectInputError('That event code is not right. Ask an organizer.');
        }

        const clean = cleanProjectInput(input);
        const screenshot = decodeScreenshot(input.screenshot);

        const db = getDb();
        const existing = await db.collection(PROJECTS).get();
        if (existing.docs.length >= MAX_PROJECTS) throw new ProjectInputError('We have received the maximum number of projects. Ask an organizer.');
        if (await deployUrlTaken(clean.deployUrl)) throw new ProjectInputError('A project with this live demo link was already submitted.');

        const id = newProjectId();
        const screenshotId = newScreenshotId();
        const editToken = newEditToken();
        const now = Date.now();
        const { email, ...fields } = clean;

        const batch = db.batch();
        batch.create(db.collection(PROJECTS).doc(id), {
            ...fields,
            deployKey: deployKey(clean.deployUrl),
            screenshotId,
            editTokenHash: hashEditToken(editToken),
            // Hidden until an organizer approves it.
            isPublishable: false,
            needsReview: true,
            createdAt: now,
            updatedAt: now,
        });
        batch.create(db.collection(CONTACTS).doc(id), { email, createdAt: now });
        batch.create(db.collection(SCREENSHOTS).doc(screenshotId), { data: screenshot.data, contentType: screenshot.contentType, updatedAt: now });
        await batch.commit();

        return { id, editToken };
    });
}

async function findByToken(token: unknown) {
    if (!isEditToken(token)) throw new ProjectInputError(BAD_LINK);
    const found = await getDb().collection(PROJECTS).where('editTokenHash', '==', hashEditToken(token)).get();
    const doc = found.docs[0];
    // The same message for "malformed" and "unknown", so the page cannot be used to probe for links.
    if (!doc) throw new ProjectInputError(BAD_LINK);
    return { id: doc.id, data: doc.data() };
}

/** What the edit page shows: the project as it is now, including its private email and its screenshot. */
export async function loadProjectForEdit(token: string): Promise<SubmitResult<EditableProject>> {
    return run(async () => {
        const { id, data } = await findByToken(token);
        const db = getDb();
        const [contact, shot, open] = await Promise.all([
            db.collection(CONTACTS).doc(id).get(),
            typeof data.screenshotId === 'string' ? db.collection(SCREENSHOTS).doc(data.screenshotId).get() : Promise.resolve(undefined),
            getSubmissionsOpen(),
        ]);
        const shotData = shot?.data();
        return {
            id,
            builderName: String(data.builderName ?? ''),
            title: String(data.title ?? ''),
            description: String(data.description ?? ''),
            githubUrl: String(data.githubUrl ?? ''),
            deployUrl: String(data.deployUrl ?? ''),
            email: String(contact.data()?.email ?? ''),
            state: data.isPublishable === true ? 'live' : 'pending',
            // Also false while the event code is unset: saving would be refused, so the page should say so.
            open: open && eventCodeConfigured(),
            screenshot: shotData ? { contentType: String(shotData.contentType), base64: Buffer.from(shotData.data).toString('base64') } : null,
        };
    });
}

/**
 * Changes a project through its edit link. The project goes back to review (hidden), whatever was changed. Only while
 * submissions are open, so nothing shifts under the judges once the form is closed.
 */
export async function updateMyProject(token: string, input: ProjectInput & { screenshot?: string }): Promise<SubmitResult<{ wasLive: boolean }>> {
    return run(async () => {
        const { id, data } = await findByToken(token);
        await assertOpen();

        const clean = cleanProjectInput(input);
        const screenshot = input.screenshot ? decodeScreenshot(input.screenshot) : null;
        if (await deployUrlTaken(clean.deployUrl, id)) throw new ProjectInputError('A project with this live demo link was already submitted.');

        const db = getDb();
        const now = Date.now();
        const { email, ...fields } = clean;
        const batch = db.batch();
        batch.update(db.collection(PROJECTS).doc(id), { ...fields, deployKey: deployKey(clean.deployUrl), isPublishable: false, needsReview: true, updatedAt: now });
        batch.set(db.collection(CONTACTS).doc(id), { email, updatedAt: now }, { merge: true });
        if (screenshot && typeof data.screenshotId === 'string') {
            batch.set(db.collection(SCREENSHOTS).doc(data.screenshotId), { data: screenshot.data, contentType: screenshot.contentType, updatedAt: now });
        }
        await batch.commit();

        const wasLive = data.isPublishable === true;
        // It just left the gallery, so the cached list and the page must not keep showing it.
        if (wasLive) {
            updateTag(PROJECTS_CACHE_TAG);
            updateTag(LEADERBOARD_CACHE_TAG);
            revalidatePath('/projects');
            revalidatePath('/leaderboard');
        }
        return { wasLive };
    });
}

/** Deletes a project through its edit link (with its email and screenshot). Only while submissions are open. */
export async function withdrawMyProject(token: string): Promise<SubmitResult<null>> {
    return run(async () => {
        const { id } = await findByToken(token);
        await assertOpen();
        if (await removeProject(id)) {
            updateTag(PROJECTS_CACHE_TAG);
            updateTag(LEADERBOARD_CACHE_TAG);
            revalidatePath('/projects');
            revalidatePath('/leaderboard');
        }
        return null;
    });
}
