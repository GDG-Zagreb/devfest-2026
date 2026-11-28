import { applicationDefault, cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * Server-only Firebase Admin access. Never import this from a client component.
 *
 * Credentials (first one found wins):
 *  - FIREBASE_SERVICE_ACCOUNT: the service-account key JSON (use this on Vercel).
 *  - GOOGLE_APPLICATION_CREDENTIALS: path to the key file (use this locally, see .env.local).
 * With neither set, Firestore is "not configured" and callers fall back to the JSON files.
 * Admin access bypasses Firestore security rules, so the rules stay "deny all" for clients.
 */

export function isFirestoreConfigured(): boolean {
    return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT || process.env.GOOGLE_APPLICATION_CREDENTIALS);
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

export function getAdminAuth() {
    return getAuth(getAdminApp());
}
