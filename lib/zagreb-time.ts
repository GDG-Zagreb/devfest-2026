/**
 * Helpers for the admin schedule picker. The conference runs on Europe/Zagreb time, so organizers type
 * Zagreb wall-clock times regardless of where their browser is. Stored values use the same
 * "ISO 8601 with offset" shape as json/sessions.json (e.g. 2026-12-01T09:00:00+01:00).
 * Pure functions, safe to use from client and server.
 */

const TIME_ZONE = 'Europe/Zagreb';

const partsFormat = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
});

/** Zagreb's UTC offset in minutes at the given instant (60 in winter, 120 in summer). */
function offsetMinutes(instant: number): number {
    const parts: Record<string, string> = {};
    for (const part of partsFormat.formatToParts(new Date(instant))) parts[part.type] = part.value;

    const wallAsUtc = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute),
        Number(parts.second)
    );
    return Math.round((wallAsUtc - Math.floor(instant / 1000) * 1000) / 60000);
}

const pad = (value: number) => String(Math.abs(value)).padStart(2, '0');

/** "2026-12-01T09:00" (Zagreb wall clock, as a datetime-local input gives it) -> "2026-12-01T09:00:00+01:00". */
export function zagrebLocalToIso(local: string): string | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
    if (!match) return null;

    const [year, month, day, hour, minute] = match.slice(1).map(Number);
    const wall = Date.UTC(year, month - 1, day, hour, minute);

    // Reject things like 2026-13-45 that Date.UTC would silently roll over.
    const check = new Date(wall);
    if (
        check.getUTCFullYear() !== year ||
        check.getUTCMonth() !== month - 1 ||
        check.getUTCDate() !== day ||
        check.getUTCHours() !== hour ||
        check.getUTCMinutes() !== minute
    ) {
        return null;
    }

    // The offset depends on the instant, which depends on the offset: two passes settle it
    // (also around the daylight-saving switch).
    let offset = offsetMinutes(wall);
    offset = offsetMinutes(wall - offset * 60000);

    const sign = offset < 0 ? '-' : '+';
    return `${local}:00${sign}${pad(Math.trunc(offset / 60))}:${pad(offset % 60)}`;
}

/** An ISO timestamp -> "2026-12-01T09:00" in Zagreb time, for a datetime-local input. "" when invalid. */
export function isoToZagrebLocal(iso: string | undefined): string {
    if (!iso) return '';
    const instant = Date.parse(iso);
    if (Number.isNaN(instant)) return '';
    return new Date(instant + offsetMinutes(instant) * 60000).toISOString().slice(0, 16);
}

/** "1 Dec 2026, 09:00" in Zagreb time, for display. */
export function formatZagreb(iso: string | undefined): string {
    if (!iso) return '';
    const instant = Date.parse(iso);
    if (Number.isNaN(instant)) return iso;
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE,
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }).format(instant);
}

/** "10:15" in Zagreb time, for the timetable. */
export function formatZagrebClock(iso: string): string {
    const instant = Date.parse(iso);
    if (Number.isNaN(instant)) return iso;
    return new Intl.DateTimeFormat('en-GB', {
        timeZone: TIME_ZONE,
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    }).format(instant);
}
