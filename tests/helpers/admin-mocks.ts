import { vi } from 'vitest';

import { FakeFirestore } from './fake-firestore';

/** What a verified Google ID token decodes to (only the fields requireAdmin reads). */
export type FakeToken = { email?: string; email_verified?: boolean };

/**
 * Tokens the stubbed `verifyIdToken` accepts: the token string is looked up here, anything else is rejected like
 * an expired or forged token.
 */
export const tokens = new Map<string, FakeToken>();

/** The database every action sees. */
export let db = new FakeFirestore();

export function resetDb(): FakeFirestore {
    db = new FakeFirestore();
    return db;
}

export const verifyIdToken = vi.fn(async (token: string) => {
    const decoded = tokens.get(token);
    if (!decoded) throw new Error('auth/argument-error: invalid token');
    return decoded;
});

/** Used inside `vi.mock('@/lib/firebase-admin', ...)`: real env-based helpers, fake database and auth. */
export async function fakeFirebaseAdmin() {
    const actual = await vi.importActual<typeof import('@/lib/firebase-admin')>('@/lib/firebase-admin');
    return {
        ...actual,
        getDb: () => db,
        getAdminAuth: async () => ({ verifyIdToken }),
    };
}

export const ADMIN_TOKEN = 'token-of-an-organizer';
export const ADMIN_EMAIL = 'organizer@example.com';

/** Configures the environment as a signed-in, allowlisted organizer would see it. */
export function signInAsAdmin(stubEnv: (name: string, value: string) => void) {
    stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/not/used/by/the/fakes.json');
    stubEnv('ADMIN_EMAILS', `Other@Example.com, ${ADMIN_EMAIL}`);
    tokens.clear();
    tokens.set(ADMIN_TOKEN, { email: 'Organizer@Example.com', email_verified: true });
}
