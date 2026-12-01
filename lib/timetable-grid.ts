/**
 * Where an item's guided starts sit in the agenda grid. The grid has one row between every two neighbouring start/end
 * times (`points`, in milliseconds, sorted), and a card spans the rows of its own time range. When every guided start
 * is one of those row boundaries, each start can be drawn exactly beside its slot (a workshop that starts at each
 * talk slot). Pure and client-safe.
 */

/**
 * For each guided start, the row it begins at, counted from the first row of the item (0 = the item's own start).
 * Null when any start is not a row boundary inside the item, so the card falls back to a plain list of times.
 */
export function alignGuidedStarts(item: { startTime: string; endTime: string; guidedStarts?: string[] }, points: number[]): number[] | null {
    if (!item.guidedStarts || item.guidedStarts.length === 0) return null;
    const first = points.indexOf(Date.parse(item.startTime));
    const end = points.indexOf(Date.parse(item.endTime));
    if (first < 0 || end < 0) return null;

    const rows: number[] = [];
    for (const start of item.guidedStarts) {
        const row = points.indexOf(Date.parse(start)) - first;
        if (row < 0 || first + row >= end) return null;
        rows.push(row);
    }
    return rows;
}

/**
 * What is wrong with each guided start typed in the admin, as a message under its row (null = fine, or still empty).
 * All values are "HH:MM" clock times on the item's day, so a plain text comparison orders them. `start` and `end` are
 * the item's times as currently typed in the same form, so moving the item re-checks its starts at once. A start must
 * be at or after the item's start and before its end, and must not repeat an earlier row.
 */
export function guidedStartProblems(starts: string[], start: string, end: string): (string | null)[] {
    const known = Boolean(start) && Boolean(end);
    return starts.map((value, index) => {
        if (!value || !known) return null;
        if (value < start) return `Must be at or after the start (${start}).`;
        if (value >= end) return `Must be before the end (${end}).`;
        if (starts.slice(0, index).includes(value)) return 'This start is already listed.';
        return null;
    });
}
