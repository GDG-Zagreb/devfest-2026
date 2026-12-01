import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { Timetable } from '@/components/timetable';
import type { PublicTimetableItem } from '@/lib/timetable';
import { DEFAULT_STAGE_NAMES } from '@/lib/timetable-constants';

const T = (clock: string) => `2026-12-05T${clock}:00+01:00`;
const slot = (id: string, start: string, end: string, title: string): PublicTimetableItem => ({
    id,
    track: 'talks',
    kind: 'session',
    startTime: T(start),
    endTime: T(end),
    title,
    tba: false,
});
const talks = [slot('a', '11:30', '12:00', 'Talk one'), slot('b', '12:00', '12:30', 'Talk two'), slot('c', '12:30', '13:00', 'Talk three')];
const workshop = (guidedStarts?: string[]): PublicTimetableItem => ({
    id: 'w',
    track: 'workshops',
    kind: 'session',
    startTime: T('11:30'),
    endTime: T('13:00'),
    title: 'City Rush',
    guidedStarts,
    tba: false,
});

/** The visible text of the rendered agenda (tags and React's text separators removed). */
const textOf = (items: PublicTimetableItem[]) =>
    renderToStaticMarkup(createElement(Timetable, { items, stageNames: DEFAULT_STAGE_NAMES }))
        .replace(/<!-- -->/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ');
const markupOf = (items: PublicTimetableItem[]) => renderToStaticMarkup(createElement(Timetable, { items, stageNames: DEFAULT_STAGE_NAMES }));

describe('the agenda card of an item with guided starts', () => {
    it('shows a marker for each start, and that people may stay until the end', () => {
        const text = textOf([...talks, workshop([T('11:30'), T('12:00'), T('12:30')])]);
        for (const clock of ['11:30', '12:00', '12:30']) expect(text).toContain(`Guided start ${clock}`);
        expect(text).toContain('Stay as long as you like, until 13:00.');
    });

    it('sits on the grid rows (a subgrid) when every start is a slot of the grid', () => {
        expect(markupOf([...talks, workshop([T('11:30'), T('12:00'), T('12:30')])])).toContain('grid-rows-subgrid');
    });

    it('falls back to a list of times when a start is not a slot of the grid', () => {
        const items = [...talks, workshop([T('11:30'), T('11:45')])];
        expect(markupOf(items)).not.toContain('grid-rows-subgrid');
        const text = textOf(items);
        expect(text).toContain('Guided starts 11:30 11:45');
        expect(text).toContain('Stay as long as you like, until 13:00.');
    });

    it('is listed as times on the phone layout, which has no grid rows', () => {
        // The phone list is always in the markup (hidden on wide screens), and always shows the times.
        expect(textOf([...talks, workshop([T('11:30'), T('12:00'), T('12:30')])])).toContain('Guided starts 11:30 12:00 12:30');
    });

    it('does not appear on an item without guided starts', () => {
        expect(textOf([...talks, workshop()])).not.toContain('Guided start');
        expect(textOf([...talks, workshop([])])).not.toContain('Guided start');
        expect(markupOf([...talks, workshop()])).not.toContain('grid-rows-subgrid');
    });
});
