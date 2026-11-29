import type { NextRequest } from 'next/server';

import { API_CORS_HEADERS, apiError, apiPreflight } from '@/lib/api-response';
import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { UPLOADED_PHOTO_PREFIX } from '@/lib/speaker-constants';
import { getSpeakerRecords, isLive } from '@/lib/speakers';

// GET /api/speaker-photos/{id}?v={timestamp} -> the uploaded photo of a speaker.
// Embargo: only served while a live speaker points at this photo, so an unannounced speaker's photo cannot be
// fetched by guessing the URL. Everything else (unknown id, hidden speaker, no photo) is the same 404, in the same
// JSON shape as the rest of the API. It is never cached, so a photo becomes available the moment its speaker is revealed.
const notFound = () => apiError('Photo not found', 404, { 'Cache-Control': 'no-store' });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!isFirestoreConfigured() || !/^[a-z0-9-]+$/.test(id)) return notFound();

    const speakers = await getSpeakerRecords();
    const owner = speakers.find((speaker) => speaker.imgSrc.split('?')[0] === `${UPLOADED_PHOTO_PREFIX}${id}`);
    if (!owner || !isLive(owner)) return notFound();

    const doc = await getDb().collection('speakerPhotos').doc(id).get();
    const data = doc.data();
    if (!data) return notFound();

    // A photo keeps its id when it is replaced; the ?v= timestamp in the speaker's imgSrc is what changes, so the
    // CDN and browsers must keep the query string in their cache key (they do by default). A client that strips ?v=
    // may see the old photo for up to an hour. The same hour bounds how long a photo stays cached after its speaker
    // is unpublished.
    return new Response(new Uint8Array(data.data), {
        headers: {
            'Content-Type': String(data.contentType),
            'Cache-Control': 'public, max-age=3600, s-maxage=3600',
            'X-Content-Type-Options': 'nosniff',
            ...API_CORS_HEADERS,
        },
    });
}

export function OPTIONS() {
    return apiPreflight();
}
