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

// Firebase Admin error codes that mean "this token is no good" (expired, malformed, revoked). Anything else that goes
// wrong while verifying (the auth code failing to load, a network error fetching Google's keys) is a server problem,
// and telling the organizer to "sign in again" would just send them round in circles.
const BAD_TOKEN_CODES = new Set(['auth/argument-error', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/invalid-id-token', 'auth/user-disabled']);

export async function requireAdmin(idToken: unknown): Promise<string> {
    if (!isFirestoreConfigured()) throw new AdminError('Firebase is not configured on the server.');
    if (typeof idToken !== 'string' || idToken.length === 0) throw new AdminError('Not signed in.');

    let decoded;
    try {
        // `true` also asks Firebase whether the account's sessions were revoked or the account disabled, so removing an
        // organizer's access (revoking their tokens, or disabling them) takes effect at once, not when the token expires
        // (up to an hour). It costs one extra Firebase lookup per action.
        decoded = await (await getAdminAuth()).verifyIdToken(idToken, true);
    } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        if (typeof code === 'string' && BAD_TOKEN_CODES.has(code)) throw new AdminError('Your session expired. Sign in again.');
        // Logged without the token, so the cause shows up in the server logs.
        console.error('Admin sign-in could not be verified:', error);
        throw new AdminError('The server could not verify your sign-in. Check the server logs, then try again.');
    }

    const email = decoded.email?.toLowerCase();
    // The admin screen string-matches "not allowed" to show the access-denied panel.
    if (!email || decoded.email_verified !== true || !allowedEmails().has(email)) {
        throw new AdminError('This Google account is not allowed to manage the site.');
    }
    return email;
}

/** Like `guard`, and also gives the action the verified email of whoever is calling (a judge is identified by it). */
export async function guardAs<T>(idToken: unknown, run: (email: string) => Promise<T>): Promise<ActionResult<T>> {
    try {
        const email = await requireAdmin(idToken);
        return { ok: true, data: await run(email) };
    } catch (error) {
        if (error instanceof AdminError) return { ok: false, error: error.message };
        console.error('Admin action failed:', error);
        return { ok: false, error: 'Something went wrong. Try again.' };
    }
}

export async function guard<T>(idToken: unknown, run: () => Promise<T>): Promise<ActionResult<T>> {
    return guardAs(idToken, () => run());
}
