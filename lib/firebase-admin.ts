import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Server-only Firebase Admin access. Never import this from a client component.
 *
 * Credentials (first one found wins):
 *  - FIREBASE_SERVICE_ACCOUNT: the service-account key JSON (use this on Vercel).
 *  - GOOGLE_APPLICATION_CREDENTIALS: path to the key file (use this locally, see .env.local).
 * With neither set, Firestore is "not configured": on a developer machine callers then use the JSON seed files
 * (see `seedFallbackAllowed`), on Vercel they show nothing.
 * Admin access bypasses Firestore security rules, so the rules stay "deny all" for clients.
 */

export function isFirestoreConfigured(): boolean {
    return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.GOOGLE_APPLICATION_CREDENTIALS);
}

/**
 * Firestore is the source of truth for speakers and the timetable. The JSON files in json/ are seed data
 * only (scripts/seed-firestore.js). They are used at runtime in exactly one case: a developer machine with no
 * credentials, so the site still renders locally. On Vercel (VERCEL is always set there) a missing or failing
 * Firestore shows nothing instead of a stale snapshot, because a snapshot could reveal someone who was
 * unpublished in the admin.
 */
export function seedFallbackAllowed(): boolean {
    return !isFirestoreConfigured() && !process.env.VERCEL;
}

function getAdminApp(): App {
    const existing = getApps()[0];
    if (existing) return existing;

    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    return initializeApp({
        credential: raw ? cert(JSON.parse(raw)) : applicationDefault(),
    });
}

export function getDb() {
    return getFirestore(getAdminApp());
}

/**
 * Loaded on demand, not at the top of the file: `firebase-admin/auth` pulls in jwks-rsa and the ESM-only jose, which
 * fail to load on a Node older than 22.12. Only the admin sign-in needs it, so the public pages and the API (which
 * only read Firestore through `getDb`) must never depend on it.
 */
export async function getAdminAuth() {
    const { getAuth } = await import('firebase-admin/auth');
    return getAuth(getAdminApp());
}
