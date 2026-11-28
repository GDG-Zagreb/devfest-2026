import type { NextRequest } from 'next/server';

import { apiError, apiJson, apiPreflight } from '@/lib/api-response';
import { getEvent, getPublishedSessions, isSessionType, SESSION_TYPES } from '@/lib/sessions';

// GET /api/sessions               -> all sessions
// GET /api/sessions?type=talk     -> talks only (also: workshop, pitch)
export async function GET(request: NextRequest) {
    const type = request.nextUrl.searchParams.get('type');

    if (type === null) {
        return apiJson({ event: getEvent(), sessions: await getPublishedSessions() });
    }

    const normalized = type.toLowerCase();
    if (!isSessionType(normalized)) {
        const quoted = SESSION_TYPES.map((value) => `'${value}'`);
        return apiError(`Invalid type. Use ${quoted.slice(0, -1).join(', ')} or ${quoted[quoted.length - 1]}.`, 400);
    }

    return apiJson({ event: getEvent(), sessions: await getPublishedSessions(normalized) });
}

export function OPTIONS() {
    return apiPreflight();
}
