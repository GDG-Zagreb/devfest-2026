import { describe, expect, it } from 'vitest';

import { alignGuidedStarts, guidedStartProblems } from '@/lib/timetable-grid';

const T = (clock: string) => `2026-12-05T${clock}:00+01:00`;
const ms = (clock: string) => Date.parse(T(clock));
// The rows of a grid with a 30-minute talk slot structure: 11:30, 12:00, 12:30, 13:00.
const points = ['11:30', '12:00', '12:30', '13:00'].map(ms);
const workshop = { startTime: T('11:30'), endTime: T('13:00') };

describe('alignGuidedStarts', () => {
    it('gives the row of each start, counted from the first row of the item', () => {
        expect(alignGuidedStarts({ ...workshop, guidedStarts: [T('11:30'), T('12:00'), T('12:30')] }, points)).toEqual([0, 1, 2]);
        expect(alignGuidedStarts({ ...workshop, guidedStarts: [T('12:00')] }, points)).toEqual([1]);
    });

    it('counts from the item, not from the grid, when the item starts in a later row', () => {
        expect(alignGuidedStarts({ startTime: T('12:00'), endTime: T('13:00'), guidedStarts: [T('12:00'), T('12:30')] }, points)).toEqual([0, 1]);
    });

    it('is null when a start is not on a row boundary, so the card falls back to a list of times', () => {
        expect(alignGuidedStarts({ ...workshop, guidedStarts: [T('11:30'), T('11:45')] }, points)).toBeNull();
    });

    it('is null for a start outside the item or at its end, and for an item without starts', () => {
        expect(alignGuidedStarts({ startTime: T('12:00'), endTime: T('13:00'), guidedStarts: [T('11:30')] }, points)).toBeNull();
        expect(alignGuidedStarts({ ...workshop, guidedStarts: [T('13:00')] }, points)).toBeNull();
        expect(alignGuidedStarts(workshop, points)).toBeNull();
        expect(alignGuidedStarts({ ...workshop, guidedStarts: [] }, points)).toBeNull();
    });

    it('is null when the item itself is not on the grid', () => {
        expect(alignGuidedStarts({ startTime: T('11:00'), endTime: T('13:00'), guidedStarts: [T('11:30')] }, points)).toBeNull();
    });
});

describe('guidedStartProblems (the admin dialog)', () => {
    const problems = (starts: string[], start = '11:30', end = '13:00') => guidedStartProblems(starts, start, end);

    it('accepts starts from the start of the item up to the minute before its end', () => {
        expect(problems(['11:30', '12:00', '12:59'])).toEqual([null, null, null]);
    });

    it('refuses a start before the item starts', () => {
        expect(problems(['11:29'])).toEqual(['Must be at or after the start (11:30).']);
        expect(problems(['09:00'])).toEqual(['Must be at or after the start (11:30).']);
    });

    it('refuses a start at or after the end, since nobody can join something that has finished', () => {
        expect(problems(['13:00'])).toEqual(['Must be before the end (13:00).']);
        expect(problems(['14:30'])).toEqual(['Must be before the end (13:00).']);
    });

    it('refuses a repeat, on the later row only', () => {
        expect(problems(['12:00', '12:00'])).toEqual([null, 'This start is already listed.']);
    });

    it('says which row is wrong when only one is', () => {
        expect(problems(['11:30', '14:00', '12:30'])).toEqual([null, 'Must be before the end (13:00).', null]);
    });

    it('ignores rows that are still empty, and cannot judge anything while the start or end is empty', () => {
        expect(problems(['', '12:00'])).toEqual([null, null]);
        expect(guidedStartProblems(['12:00'], '', '13:00')).toEqual([null]);
        expect(guidedStartProblems(['12:00'], '11:30', '')).toEqual([null]);
    });

    it('judges against the times as currently typed, so moving the item re-checks its starts', () => {
        const starts = ['11:30', '12:30'];
        expect(guidedStartProblems(starts, '11:30', '13:00')).toEqual([null, null]);
        expect(guidedStartProblems(starts, '11:30', '12:00')).toEqual([null, 'Must be before the end (12:00).']);
        expect(guidedStartProblems(starts, '12:00', '13:00')).toEqual(['Must be at or after the start (12:00).', null]);
    });
});
