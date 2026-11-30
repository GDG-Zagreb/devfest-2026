import type { NextRequest } from 'next/server';

import { API_CORS_HEADERS, apiError, apiPreflight } from '@/lib/api-response';
import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { isScreenshotId } from '@/lib/ids';
import { SCREENSHOT_URL_PREFIX } from '@/lib/project-constants';
import { SCREENSHOTS } from '@/lib/project-store';
import { getPublicProjects } from '@/lib/projects';

// GET /api/project-screenshots/{id}?v={timestamp} -> the screenshot of an approved project.
// Embargo: only served while an approved project points at this screenshot, so a submission that is still in review
// (or was sent back to review after an edit) cannot be fetched by guessing the URL. Everything else (unknown id,
// hidden project, no image) is the same 404, in the same JSON shape as the rest of the API, and is never cached.
const notFound = () => apiError('Screenshot not found', 404, { 'Cache-Control': 'no-store' });

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    const { id } = await params;
    if (!isFirestoreConfigured() || !isScreenshotId(id)) return notFound();

    const projects = await getPublicProjects();
    if (!projects.some((project) => project.screenshotUrl.split('?')[0] === `${SCREENSHOT_URL_PREFIX}${id}`)) return notFound();

    const data = (await getDb().collection(SCREENSHOTS).doc(id).get()).data();
    if (!data) return notFound();

    // A screenshot keeps its id when it is replaced; the ?v= timestamp in the project's URL is what changes, so the
    // CDN and browsers keep the query string in their cache key. Like speaker photos, a screenshot can stay cached for
    // up to an hour after its project is hidden.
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
