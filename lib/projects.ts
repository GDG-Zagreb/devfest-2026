import { unstable_cache } from 'next/cache';

import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { isScreenshotId } from '@/lib/ids';
import { SCREENSHOT_URL_PREFIX } from '@/lib/project-constants';
import { cleanProjectFields } from '@/lib/project-validation';

/**
 * Submitted builder projects (the gallery on /projects).
 *
 * Source of truth: the Firestore `projects` collection. A submission starts hidden (`isPublishable: false`) and only
 * appears once an organizer approves it, the same embargo idea as speakers. `getPublicProjects()` is the only safe
 * public read: it keeps approved projects only, re-checks every stored field (a hand-edited document with a bad link
 * is dropped, not shown) and copies fields one by one, so nothing private (the contact email lives in another
 * collection, the edit-token hash on the document) can reach a page even by accident. Cached 1 h under tag
 * `projects`; whatever writes the collection must call `updateTag(PROJECTS_CACHE_TAG)`.
 *
 * With Firestore not configured or failing, nothing is shown (fail closed). There is no seed file for projects.
 */

export const PROJECTS_CACHE_TAG = 'projects';
const CACHE_SECONDS = 60 * 60;

export type PublicProject = {
    id: string;
    builderName: string;
    title: string;
    description: string;
    githubUrl: string;
    deployUrl: string;
    screenshotUrl: string;
};

/** The public shape of a stored project, or null when it is not approved or its data is not valid. */
export function toPublicProject(id: string, data: Record<string, unknown>): PublicProject | null {
    if (data.isPublishable !== true) return null;
    if (typeof data.screenshotId !== 'string' || !isScreenshotId(data.screenshotId)) return null;
    try {
        const fields = cleanProjectFields(data);
        const version = typeof data.updatedAt === 'number' ? data.updatedAt : 0;
        return { id, ...fields, screenshotUrl: `${SCREENSHOT_URL_PREFIX}${data.screenshotId}?v=${version}` };
    } catch {
        console.error(`Firestore projects/${id} ignored: stored data is not valid.`);
        return null;
    }
}

const loadFromFirestore = unstable_cache(
    async (): Promise<PublicProject[]> => {
        const snapshot = await getDb().collection('projects').get();
        const created = (data: Record<string, unknown>) => (typeof data.createdAt === 'number' ? data.createdAt : 0);
        return snapshot.docs
            .sort((a, b) => created(a.data()) - created(b.data()) || a.id.localeCompare(b.id))
            .flatMap((doc) => {
                const project = toPublicProject(doc.id, doc.data());
                return project ? [project] : [];
            });
    },
    ['projects-from-firestore'],
    { tags: [PROJECTS_CACHE_TAG], revalidate: CACHE_SECONDS }
);

/** Approved projects, oldest submission first. Empty when Firestore is not configured or fails. */
export async function getPublicProjects(): Promise<PublicProject[]> {
    if (!isFirestoreConfigured()) return [];
    try {
        return await loadFromFirestore();
    } catch (error) {
        console.error('Firestore projects read failed; showing no projects:', error);
        return [];
    }
}

export const SUBMISSIONS_CACHE_TAG = 'submissions';

// Every visit to /submit asks this, and anyone can visit, so it is cached for a short time. The admin switch expires
// the tag (`setSubmissionsOpen`), so closing or opening takes effect at once. A failed read is never cached.
const readSubmissionsOpen = unstable_cache(
    async () => (await getDb().collection('settings').doc('submissions').get()).data()?.open === true,
    ['submissions-open'],
    { tags: [SUBMISSIONS_CACHE_TAG], revalidate: 60 }
);

/** Whether /submit accepts projects right now. Closed until an organizer opens it in /admin, and when it cannot be read. */
export async function getSubmissionsOpen(): Promise<boolean> {
    if (!isFirestoreConfigured()) return false;
    try {
        return await readSubmissionsOpen();
    } catch (error) {
        console.error('Could not read the submissions setting; treating submissions as closed:', error);
        return false;
    }
}

/** The shared event code is set. Without it the form stays closed. */
export function eventCodeConfigured(): boolean {
    return Boolean(process.env.SUBMIT_CODE?.trim());
}
