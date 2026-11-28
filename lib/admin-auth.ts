import { getAdminAuth, isFirestoreConfigured } from '@/lib/firebase-admin';

/**
 * Shared by the organizer server actions (app/admin/*.ts). Deliberately NOT a 'use server' file: everything
 * exported from one of those becomes a callable endpoint, and `guard` must only ever run inside an action.
 *
 * Every action takes the caller's Firebase ID token, verifies it with the Admin SDK and checks the verified
 * Google email against ADMIN_EMAILS (comma separated). Nothing is trusted from the browser except the token
 * itself. With ADMIN_EMAILS unset nobody is allowed.
 */

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** An error whose message is safe to show to the organizer. Anything else is logged and hidden. */
export class AdminError extends Error {}

function allowedEmails(): Set<string> {
    return new Set(
        (process.env.ADMIN_EMAILS ?? '')
            .split(',')
            .map((email) => email.trim().toLowerCase())
            .filter(Boolean)
    );
}

export async function requireAdmin(idToken: unknown): Promise<string> {
    if (!isFirestoreConfigured()) throw new AdminError('Firebase is not configured on the server.');
    if (typeof idToken !== 'string' || idToken.length === 0) throw new AdminError('Not signed in.');

    let decoded;
    try {
        decoded = await (await getAdminAuth()).verifyIdToken(idToken);
    } catch {
        throw new AdminError('Your session expired. Sign in again.');
    }

    const email = decoded.email?.toLowerCase();
    // The admin screen string-matches "not allowed" to show the access-denied panel.
    if (!email || decoded.email_verified !== true || !allowedEmails().has(email)) {
        throw new AdminError('This Google account is not allowed to manage the site.');
    }
    return email;
}

export async function guard<T>(idToken: unknown, run: () => Promise<T>): Promise<ActionResult<T>> {
    try {
        await requireAdmin(idToken);
        return { ok: true, data: await run() };
    } catch (error) {
        if (error instanceof AdminError) return { ok: false, error: error.message };
        console.error('Admin action failed:', error);
        return { ok: false, error: 'Something went wrong. Try again.' };
    }
}
