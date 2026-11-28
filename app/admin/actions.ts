'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { FieldValue } from 'firebase-admin/firestore';

import { getAdminAuth, getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { MAX_FEATURED } from '@/lib/speaker-constants';
import { isLive, SPEAKERS_CACHE_TAG, validateSchedule, type SpeakerRecord } from '@/lib/speakers';

/**
 * Organizer actions. Every action takes the caller's Firebase ID token, verifies it with the Admin SDK
 * and checks the verified Google email against ADMIN_EMAILS (comma separated). Nothing is trusted
 * from the browser except the token itself. With ADMIN_EMAILS unset nobody is allowed.
 */

export type SpeakerStatus = 'live' | 'scheduled' | 'expired' | 'hidden' | 'invalid';

export type AdminSpeaker = {
    id: string;
    speakerName: string;
    type: string;
    title: string;
    isPublishable: boolean;
    isFeatured: boolean;
    publishAt?: string;
    unpublishAt?: string;
    status: SpeakerStatus;
};

export type SpeakerPatch = {
    isPublishable?: boolean;
    isFeatured?: boolean;
    /** ISO 8601 with offset, or null to clear. */
    publishAt?: string | null;
    unpublishAt?: string | null;
};

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

class AdminError extends Error {}

function allowedEmails(): Set<string> {
    return new Set(
        (process.env.ADMIN_EMAILS ?? '')
            .split(',')
            .map((email) => email.trim().toLowerCase())
            .filter(Boolean)
    );
}

async function requireAdmin(idToken: unknown): Promise<string> {
    if (!isFirestoreConfigured()) throw new AdminError('Firebase is not configured on the server.');
    if (typeof idToken !== 'string' || idToken.length === 0) throw new AdminError('Not signed in.');

    let decoded;
    try {
        decoded = await getAdminAuth().verifyIdToken(idToken);
    } catch {
        throw new AdminError('Your session expired. Sign in again.');
    }

    const email = decoded.email?.toLowerCase();
    if (!email || decoded.email_verified !== true || !allowedEmails().has(email)) {
        throw new AdminError('This Google account is not allowed to manage speakers.');
    }
    return email;
}

async function guard<T>(idToken: unknown, run: () => Promise<T>): Promise<ActionResult<T>> {
    try {
        await requireAdmin(idToken);
        return { ok: true, data: await run() };
    } catch (error) {
        if (error instanceof AdminError) return { ok: false, error: error.message };
        console.error('Admin action failed:', error);
        return { ok: false, error: 'Something went wrong. Try again.' };
    }
}

const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

function toAdminSpeaker(id: string, data: Record<string, unknown>, now: Date): AdminSpeaker {
    const record = {
        speakerName: str(data.speakerName) ?? id,
        isPublishable: data.isPublishable === true,
        isFeatured: data.isFeatured === true,
        publishAt: str(data.publishAt),
        unpublishAt: str(data.unpublishAt),
    } as SpeakerRecord;

    let status: SpeakerStatus;
    if (!record.isPublishable) {
        status = 'hidden';
    } else if (isLive(record, now)) {
        status = 'live';
    } else if (record.publishAt && Date.parse(record.publishAt) > now.getTime()) {
        status = 'scheduled';
    } else if (record.unpublishAt && Date.parse(record.unpublishAt) <= now.getTime()) {
        status = 'expired';
    } else {
        status = 'invalid';
    }

    return {
        id,
        speakerName: record.speakerName,
        type: str(data.type) ?? '',
        title: str(data.name) ?? '',
        isPublishable: record.isPublishable,
        isFeatured: record.isFeatured,
        publishAt: record.publishAt,
        unpublishAt: record.unpublishAt,
        status,
    };
}

export async function listSpeakers(idToken: string): Promise<ActionResult<AdminSpeaker[]>> {
    return guard(idToken, async () => {
        const now = new Date();
        const snapshot = await getDb().collection('speakers').get();
        const orderOf = (data: Record<string, unknown>) => (typeof data.order === 'number' ? data.order : Infinity);

        return snapshot.docs
            .sort((a, b) => orderOf(a.data()) - orderOf(b.data()) || a.id.localeCompare(b.id))
            .map((doc) => toAdminSpeaker(doc.id, doc.data(), now));
    });
}

export async function updateSpeaker(
    idToken: string,
    id: string,
    patch: SpeakerPatch
): Promise<ActionResult<AdminSpeaker>> {
    return guard(idToken, async () => {
        if (typeof id !== 'string' || !id || id.includes('/')) throw new AdminError('Invalid speaker.');
        if (typeof patch !== 'object' || patch === null) throw new AdminError('Invalid change.');

        const allowed = ['isPublishable', 'isFeatured', 'publishAt', 'unpublishAt'];
        const unknownKey = Object.keys(patch).find((key) => !allowed.includes(key));
        if (unknownKey) throw new AdminError(`Cannot change "${unknownKey}".`);

        for (const key of ['isPublishable', 'isFeatured'] as const) {
            if (patch[key] !== undefined && typeof patch[key] !== 'boolean') throw new AdminError(`${key} must be true or false.`);
        }
        for (const key of ['publishAt', 'unpublishAt'] as const) {
            if (patch[key] !== undefined && patch[key] !== null && typeof patch[key] !== 'string') {
                throw new AdminError(`${key} must be a date or empty.`);
            }
        }

        const ref = getDb().collection('speakers').doc(id);
        const existing = await ref.get();
        if (!existing.exists) throw new AdminError('Speaker not found.');
        const current = existing.data() ?? {};

        const merged: Record<string, unknown> = { ...current };
        const update: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) continue;
            if (value === null) {
                delete merged[key];
                update[key] = FieldValue.delete();
            } else {
                merged[key] = value;
                update[key] = value;
            }
        }
        if (Object.keys(update).length === 0) throw new AdminError('Nothing to change.');

        const scheduleProblems = validateSchedule({
            speakerName: str(merged.speakerName) ?? id,
            publishAt: str(merged.publishAt),
            unpublishAt: str(merged.unpublishAt),
        } as SpeakerRecord);
        if (scheduleProblems.length > 0) throw new AdminError(scheduleProblems[0].replace(/^speaker "[^"]*": /, ''));

        if (patch.isFeatured === true && current.isFeatured !== true) {
            const featured = await getDb().collection('speakers').where('isFeatured', '==', true).count().get();
            if (featured.data().count >= MAX_FEATURED) {
                throw new AdminError(`At most ${MAX_FEATURED} speakers can be featured. Turn one off first.`);
            }
        }

        await ref.update(update);

        // Expire the cached Firestore read right away, then rebuild the pages that show speakers.
        // (The public API's CDN cache still lags by up to ~60 s.)
        updateTag(SPEAKERS_CACHE_TAG);
        revalidatePath('/');
        revalidatePath('/speakers');

        return toAdminSpeaker(id, merged, new Date());
    });
}
