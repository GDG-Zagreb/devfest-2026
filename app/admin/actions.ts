'use server';

import { revalidatePath, updateTag } from 'next/cache';
import { FieldValue } from 'firebase-admin/firestore';

import { getAdminAuth, getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { MAX_FEATURED, UPLOADED_PHOTO_PREFIX } from '@/lib/speaker-constants';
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
    speakerInfo: string;
    company?: string;
    info: string;
    bio?: string;
    imgSrc: string;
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

/** What the speaker form sends. `speakerName` is fixed after creation (sessions refer to it). */
export type SpeakerInput = {
    speakerName: string;
    type: string;
    speakerInfo: string;
    company: string;
    /** Talk title. */
    name: string;
    /** Talk description. */
    info: string;
    bio: string;
    /** A new photo as base64 (already resized in the browser). Omit to keep the current one. */
    photo?: string;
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
        speakerInfo: str(data.speakerInfo) ?? '',
        company: str(data.company),
        info: str(data.info) ?? '',
        bio: str(data.bio),
        imgSrc: str(data.imgSrc) ?? '',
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

const SPEAKER_TYPES = ['Talk', 'Workshop'];

// The browser resizes photos to ~900 px before sending (about 100-300 KB). Firestore documents are capped at
// 1 MiB, so the server refuses anything bigger than this regardless of what the browser claims.
const MAX_PHOTO_BYTES = 450_000;

const slugify = (name: string) =>
    name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');

/** Identifies the image from its first bytes, ignoring whatever type the browser claimed. */
function sniffImageType(bytes: Buffer): 'image/webp' | 'image/jpeg' | 'image/png' | null {
    if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
    if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
    if (bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    return null;
}

type DecodedPhoto = { data: Buffer; contentType: string };

function decodePhoto(photo: unknown): DecodedPhoto | null {
    if (photo === undefined || photo === '') return null;
    if (typeof photo !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(photo)) throw new AdminError('The photo could not be read. Try another file.');

    const data = Buffer.from(photo, 'base64');
    if (data.length > MAX_PHOTO_BYTES) throw new AdminError('The photo is too large. Try a smaller image.');
    const contentType = sniffImageType(data);
    if (!contentType) throw new AdminError('The photo must be a JPEG, PNG or WebP image.');
    return { data, contentType };
}

/** Validates and trims the text fields. Throws AdminError with a message meant for the organizer. */
function cleanInput(input: unknown): Omit<SpeakerInput, 'photo'> {
    if (typeof input !== 'object' || input === null) throw new AdminError('Invalid speaker.');
    const raw = input as Record<string, unknown>;
    const field = (key: string) => (typeof raw[key] === 'string' ? (raw[key] as string).trim() : '');

    const clean = {
        speakerName: field('speakerName'),
        type: field('type'),
        speakerInfo: field('speakerInfo'),
        company: field('company'),
        name: field('name'),
        info: field('info'),
        bio: field('bio'),
    };

    const limits: [keyof typeof clean, string, number, boolean][] = [
        ['speakerName', 'Name', 80, true],
        ['speakerInfo', 'Role and company line', 160, true],
        ['company', 'Company', 80, false],
        ['name', 'Talk title', 200, true],
        ['info', 'Talk description', 1500, true],
        ['bio', 'Bio', 1200, false],
    ];
    for (const [key, label, max, required] of limits) {
        if (required && !clean[key]) throw new AdminError(`${label} is required.`);
        if (clean[key].length > max) throw new AdminError(`${label} is too long (max ${max} characters).`);
    }
    if (!SPEAKER_TYPES.includes(clean.type)) throw new AdminError(`Type must be ${SPEAKER_TYPES.join(' or ')}.`);
    return clean;
}

/**
 * Creates a speaker (`id` null) or edits one. New speakers need a photo and start hidden and not featured
 * (embargo-safe). The name of an existing speaker cannot change: sessions refer to it. A new photo is stored in
 * the `speakerPhotos` collection (Firebase Storage needs a paid plan) and served by /api/speaker-photos/{id},
 * which only serves photos of live speakers.
 */
export async function saveSpeaker(
    idToken: string,
    id: string | null,
    input: SpeakerInput
): Promise<ActionResult<AdminSpeaker>> {
    return guard(idToken, async () => {
        const clean = cleanInput(input);
        const photo = decodePhoto((input as { photo?: unknown }).photo);
        const db = getDb();
        const collection = db.collection('speakers');
        const batch = db.batch();
        const now = Date.now();
        let saved: Record<string, unknown>;

        if (id === null) {
            const newId = slugify(clean.speakerName);
            if (!newId) throw new AdminError('Name must contain letters or digits.');
            if (!photo) throw new AdminError('Add a photo.');

            const all = await collection.get();
            const names = all.docs.map((doc) => str(doc.data().speakerName)?.toLowerCase());
            if (all.docs.some((doc) => doc.id === newId) || names.includes(clean.speakerName.toLowerCase())) {
                throw new AdminError('A speaker with this name already exists.');
            }
            const orders = all.docs.map((doc) => doc.data().order).filter((value): value is number => typeof value === 'number');

            saved = {
                ...clean,
                imgSrc: `${UPLOADED_PHOTO_PREFIX}${newId}?v=${now}`,
                isPublishable: false,
                isFeatured: false,
                order: (orders.length > 0 ? Math.max(...orders) : -1) + 1,
            };
            // Optional empty fields are left out rather than stored as "".
            if (!clean.company) delete saved.company;
            if (!clean.bio) delete saved.bio;
            batch.create(collection.doc(newId), saved);
            id = newId;
        } else {
            if (typeof id !== 'string' || !id || id.includes('/')) throw new AdminError('Invalid speaker.');
            const ref = collection.doc(id);
            const existing = await ref.get();
            if (!existing.exists) throw new AdminError('Speaker not found.');
            const current = existing.data() ?? {};
            if (clean.speakerName !== current.speakerName) {
                throw new AdminError('The speaker name cannot be changed because sessions refer to it.');
            }

            const update: Record<string, unknown> = { ...clean };
            delete update.speakerName; // unchanged (checked above), so not rewritten
            if (!clean.company) update.company = FieldValue.delete();
            if (!clean.bio) update.bio = FieldValue.delete();
            if (photo) update.imgSrc = `${UPLOADED_PHOTO_PREFIX}${id}?v=${now}`;
            batch.update(ref, update);

            saved = { ...current, ...clean };
            if (photo) saved.imgSrc = update.imgSrc;
            if (!clean.company) delete saved.company;
            if (!clean.bio) delete saved.bio;
        }

        if (photo) {
            batch.set(db.collection('speakerPhotos').doc(id), { data: photo.data, contentType: photo.contentType, updatedAt: now });
        }
        await batch.commit();

        updateTag(SPEAKERS_CACHE_TAG);
        revalidatePath('/');
        revalidatePath('/speakers');

        return toAdminSpeaker(id, saved, new Date());
    });
}

/** The stored photo of a speaker as base64, for the admin preview (works for hidden speakers too). */
export async function getSpeakerPhoto(
    idToken: string,
    id: string
): Promise<ActionResult<{ contentType: string; base64: string } | null>> {
    return guard(idToken, async () => {
        if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) throw new AdminError('Invalid speaker.');
        const doc = await getDb().collection('speakerPhotos').doc(id).get();
        const data = doc.data();
        if (!data) return null;
        return { contentType: String(data.contentType), base64: Buffer.from(data.data).toString('base64') };
    });
}
