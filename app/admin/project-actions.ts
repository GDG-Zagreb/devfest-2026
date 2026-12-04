'use server';

import { revalidatePath, updateTag } from 'next/cache';

import { AdminError, guard, type ActionResult } from '@/lib/admin-auth';
import { getDb } from '@/lib/firebase-admin';
import { isProjectId } from '@/lib/ids';
import { MAX_PROJECTS } from '@/lib/project-constants';
import { decodeScreenshot } from '@/lib/project-screenshot';
import { CONTACTS, PROJECTS, SCREENSHOTS, deployUrlTaken, removeProject } from '@/lib/project-store';
import { ProjectInputError, cleanProjectFields, cleanProjectInput, deployKey, type ProjectInput } from '@/lib/project-validation';
import { PROJECTS_CACHE_TAG, SUBMISSIONS_CACHE_TAG, eventCodeConfigured } from '@/lib/projects';
import { LEADERBOARD_CACHE_TAG } from '@/lib/scoring';

/**
 * Organizer actions for submitted projects (/admin/projects). Auth (ID token + ADMIN_EMAILS allowlist) lives in
 * lib/admin-auth.ts and runs in every action. Only organizers ever read the contact emails.
 */

export type { ActionResult };

export type AdminProject = {
    id: string;
    builderName: string;
    title: string;
    description: string;
    githubUrl: string;
    deployUrl: string;
    /** The private contact email, or null once the emails were deleted. */
    email: string | null;
    /** On /projects now. */
    isPublishable: boolean;
    /** Waiting for a first review, or sent back after the attendee edited it. */
    needsReview: boolean;
    createdAt: number;
    /** Last change by anyone. Sent back when approving, so a project edited after the list was loaded is not approved unseen. */
    updatedAt: number;
    /** Why the site would refuse to show this project (a hand-edited document), else null. */
    problem: string | null;
};

export type ProjectsAdminData = {
    projects: AdminProject[];
    submissionsOpen: boolean;
    /** SUBMIT_CODE is set on the server; the form stays closed without it. */
    codeConfigured: boolean;
    max: number;
};

export type ProjectPatch = {
    /** Approve (true) or hide (false). */
    isPublishable?: boolean;
    /** Required to approve: the `updatedAt` of the project as the organizer reviewed it. */
    expectedUpdatedAt?: number;
    /** Replaces the details; `screenshot` (base64, already shrunk in the browser) replaces the image. */
    details?: ProjectInput & { screenshot?: string };
};

const str = (value: unknown) => (typeof value === 'string' ? value : '');

/** Turns the text checks of the submit form into messages for the organizer. */
function asAdminError<T>(run: () => T): T {
    try {
        return run();
    } catch (error) {
        if (error instanceof ProjectInputError) throw new AdminError(error.message);
        throw error;
    }
}

function toAdminProject(id: string, data: Record<string, unknown>, email: string | null): AdminProject {
    let problem: string | null = null;
    try {
        cleanProjectFields(data);
    } catch (error) {
        problem = error instanceof ProjectInputError ? error.message : 'The stored data is not valid.';
    }
    return {
        id,
        builderName: str(data.builderName),
        title: str(data.title),
        description: str(data.description),
        githubUrl: str(data.githubUrl),
        deployUrl: str(data.deployUrl),
        email,
        isPublishable: data.isPublishable === true,
        needsReview: data.needsReview === true,
        createdAt: typeof data.createdAt === 'number' ? data.createdAt : 0,
        updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0,
        problem,
    };
}

/** Reads fresh (not through the public cache), newest submission first. */
async function loadData(): Promise<ProjectsAdminData> {
    const db = getDb();
    const [projects, contacts, settings] = await Promise.all([
        db.collection(PROJECTS).get(),
        db.collection(CONTACTS).get(),
        db.collection('settings').doc('submissions').get(),
    ]);
    const emails = new Map(contacts.docs.map((doc) => [doc.id, str(doc.data().email) || null]));

    return {
        projects: projects.docs
            .map((doc) => toAdminProject(doc.id, doc.data(), emails.get(doc.id) ?? null))
            .sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)),
        submissionsOpen: settings.data()?.open === true,
        codeConfigured: eventCodeConfigured(),
        max: MAX_PROJECTS,
    };
}

/** The gallery changed (or may have): expire the cached list and rebuild the page. */
function expireGallery() {
    updateTag(PROJECTS_CACHE_TAG);
    // Which projects are public decides which ones the leaderboard ranks.
    updateTag(LEADERBOARD_CACHE_TAG);
    revalidatePath('/projects');
    revalidatePath('/leaderboard');
}

function assertProjectId(id: unknown): asserts id is string {
    if (typeof id !== 'string' || !isProjectId(id)) throw new AdminError('Invalid project.');
}

export async function listProjects(idToken: string): Promise<ActionResult<ProjectsAdminData>> {
    return guard(idToken, () => loadData());
}

/**
 * Approves or hides a project, and/or replaces its details. Approving needs valid stored data (a hand-edited bad
 * link must be fixed first), the `updatedAt` the organizer reviewed (`expectedUpdatedAt`) and clears the "needs review" mark. An organizer's own edit keeps the project's
 * visibility as it is.
 */
export async function updateProject(idToken: string, id: string, patch: ProjectPatch): Promise<ActionResult<ProjectsAdminData>> {
    return guard(idToken, async () => {
        assertProjectId(id);
        if (typeof patch !== 'object' || patch === null) throw new AdminError('Invalid change.');
        const unknownKey = Object.keys(patch).find((key) => !['isPublishable', 'expectedUpdatedAt', 'details'].includes(key));
        if (unknownKey) throw new AdminError(`Cannot change "${unknownKey}".`);
        if (patch.isPublishable !== undefined && typeof patch.isPublishable !== 'boolean') throw new AdminError('Published must be on or off.');
        if (patch.isPublishable === undefined && patch.details === undefined) throw new AdminError('Nothing to change.');

        const db = getDb();
        const ref = db.collection(PROJECTS).doc(id);
        const existing = await ref.get();
        if (!existing.exists) throw new AdminError('Project not found.');
        const current = existing.data() ?? {};

        // Approving what the organizer did not see would defeat the review: the attendee could change the link between
        // the list loading and the click, and the QR code would go live on the new address.
        if (patch.isPublishable === true) {
            const stored = typeof current.updatedAt === 'number' ? current.updatedAt : 0;
            if (patch.expectedUpdatedAt !== stored) throw new AdminError('This project was changed since you opened it. The list was refreshed: review it again, then approve.');
        }

        const update: Record<string, unknown> = {};
        const batch = db.batch();
        let merged: Record<string, unknown> = { ...current };

        if (patch.details !== undefined) {
            const clean = asAdminError(() => cleanProjectInput(patch.details));
            const screenshot = patch.details.screenshot ? asAdminError(() => decodeScreenshot(patch.details?.screenshot)) : null;
            if (await deployUrlTaken(clean.deployUrl, id)) throw new AdminError('A project with this live demo link was already submitted.');

            const { email, ...fields } = clean;
            Object.assign(update, { ...fields, deployKey: deployKey(clean.deployUrl), updatedAt: Date.now() });
            merged = { ...merged, ...update };
            batch.set(db.collection(CONTACTS).doc(id), { email, updatedAt: Date.now() }, { merge: true });
            if (screenshot && typeof current.screenshotId === 'string') {
                batch.set(db.collection(SCREENSHOTS).doc(current.screenshotId), { data: screenshot.data, contentType: screenshot.contentType, updatedAt: Date.now() });
            }
        }

        if (patch.isPublishable !== undefined) {
            if (patch.isPublishable) {
                asAdminError(() => cleanProjectFields(merged));
                update.needsReview = false;
            }
            update.isPublishable = patch.isPublishable;
            // The screenshot URL carries this version, so a newly approved project never serves an older cached image.
            update.updatedAt = update.updatedAt ?? Date.now();
        }

        batch.update(ref, update);
        await batch.commit();
        expireGallery();
        return loadData();
    });
}

/** Deletes a project for good, with its email and screenshot. */
export async function deleteProject(idToken: string, id: string): Promise<ActionResult<ProjectsAdminData>> {
    return guard(idToken, async () => {
        assertProjectId(id);
        if (!(await getDb().collection(PROJECTS).doc(id).get()).exists) throw new AdminError('Project not found.');
        await removeProject(id);
        expireGallery();
        return loadData();
    });
}

/** Opens or closes /submit (new projects, edits and withdrawals). It starts closed. */
export async function setSubmissionsOpen(idToken: string, open: boolean): Promise<ActionResult<ProjectsAdminData>> {
    return guard(idToken, async () => {
        if (typeof open !== 'boolean') throw new AdminError('Open must be on or off.');
        await getDb().collection('settings').doc('submissions').set({ open }, { merge: true });
        // The public pages cache this flag briefly; expire it so the switch takes effect at once.
        updateTag(SUBMISSIONS_CACHE_TAG);
        return loadData();
    });
}

/** Deletes every contact email (the retention promise: 30 days after the event). The projects stay. */
export async function purgeContactEmails(idToken: string): Promise<ActionResult<{ deleted: number; data: ProjectsAdminData }>> {
    return guard(idToken, async () => {
        const db = getDb();
        const contacts = await db.collection(CONTACTS).get();
        // Firestore batches hold at most 500 writes.
        for (let start = 0; start < contacts.docs.length; start += 400) {
            const batch = db.batch();
            for (const doc of contacts.docs.slice(start, start + 400)) batch.delete(db.collection(CONTACTS).doc(doc.id));
            await batch.commit();
        }
        return { deleted: contacts.docs.length, data: await loadData() };
    });
}

/** A cell of the CSV: quoted, and a leading = + - @ is defused so a spreadsheet never runs it as a formula. */
function csvCell(value: string | null): string {
    const text = value ?? '';
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
}

/** Every project with its email, for the scoring sheet. */
export async function exportProjectsCsv(idToken: string): Promise<ActionResult<string>> {
    return guard(idToken, async () => {
        const { projects } = await loadData();
        const header = ['Project ID', 'Title', 'Builder', 'Email', 'GitHub', 'Live demo', 'Description', 'Status'];
        const status = (project: AdminProject) => (project.isPublishable ? 'live' : project.needsReview ? 'needs review' : 'hidden');
        const rows = projects
            .slice()
            .reverse()
            .map((project) =>
                [project.id, project.title, project.builderName, project.email, project.githubUrl, project.deployUrl, project.description, status(project)].map(csvCell).join(',')
            );
        return [header.map(csvCell).join(','), ...rows].join('\r\n');
    });
}

/** The stored screenshot as base64, for the review dialog (works for hidden projects too). */
export async function getProjectScreenshot(idToken: string, id: string): Promise<ActionResult<{ contentType: string; base64: string } | null>> {
    return guard(idToken, async () => {
        assertProjectId(id);
        const db = getDb();
        const screenshotId = (await db.collection(PROJECTS).doc(id).get()).data()?.screenshotId;
        if (typeof screenshotId !== 'string') return null;
        const data = (await db.collection(SCREENSHOTS).doc(screenshotId).get()).data();
        return data ? { contentType: String(data.contentType), base64: Buffer.from(data.data).toString('base64') } : null;
    });
}
