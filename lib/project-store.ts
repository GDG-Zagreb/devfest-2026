import { getDb } from '@/lib/firebase-admin';
import { deployKey } from '@/lib/project-validation';

/** Firestore helpers shared by the public submit actions (app/submit/actions.ts) and the admin (app/admin/project-actions.ts). */

export const PROJECTS = 'projects';
/** The private contact email of each project, under the same id. Kept apart so the public read can never include it. */
export const CONTACTS = 'projectContacts';
export const SCREENSHOTS = 'projectScreenshots';

/** True when another project already uses this deploy link (case and a trailing slash do not count). */
export async function deployUrlTaken(url: string, exceptId?: string): Promise<boolean> {
    const key = deployKey(url);
    const all = await getDb().collection(PROJECTS).get();
    return all.docs.some((doc) => doc.id !== exceptId && (doc.data().deployKey === key || (typeof doc.data().deployUrl === 'string' && safeKey(doc.data().deployUrl) === key)));
}

function safeKey(url: string): string | null {
    try {
        return deployKey(url);
    } catch {
        return null;
    }
}

/** Deletes a project with its contact email and screenshot. Resolves to whether the project was public (so the caller expires the cache). */
export async function removeProject(id: string): Promise<boolean> {
    const db = getDb();
    const ref = db.collection(PROJECTS).doc(id);
    const existing = await ref.get();
    const data = existing.data();
    if (!data) return false;

    const batch = db.batch();
    batch.delete(ref);
    batch.delete(db.collection(CONTACTS).doc(id));
    if (typeof data.screenshotId === 'string') batch.delete(db.collection(SCREENSHOTS).doc(data.screenshotId));
    await batch.commit();
    return data.isPublishable === true;
}
