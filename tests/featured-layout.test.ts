import { describe, expect, it } from 'vitest';

import { featuredLayout } from '@/lib/featured-layout';
import { MAX_FEATURED } from '@/lib/speaker-constants';

type Breakpoint = 'md' | 'lg';

/** Whether a placeholder's Tailwind classes show it at the given breakpoint (mobile shows none of them). */
function visibleAt(className: string, breakpoint: Breakpoint) {
    const classes = className.split(' ');
    if (breakpoint === 'lg') return classes.includes('lg:grid') || (classes.includes('md:grid') && !classes.includes('lg:hidden'));
    return classes.includes('md:grid');
}

/** Cards plus visible placeholders at a breakpoint: the grid has 2 columns at md and 3 at lg. */
function gridSize(count: number, breakpoint: Breakpoint) {
    const { centerLast, placeholders } = featuredLayout(count);
    return { centerLast, total: count + placeholders.filter((p) => visibleAt(p.className, breakpoint)).length };
}

describe('featuredLayout', () => {
    it('needs no placeholders when every row is full', () => {
        expect(featuredLayout(6)).toEqual({ centerLast: false, placeholders: [] });
    });

    it('centres a lone last card at 3 and 5 (2-column row) instead of padding it', () => {
        expect(featuredLayout(3).centerLast).toBe(true);
        expect(featuredLayout(5).centerLast).toBe(true);
        expect(featuredLayout(4).centerLast).toBe(false);
        expect(featuredLayout(1).centerLast).toBe(false);
    });

    it('never shows placeholders on mobile', () => {
        for (let count = 0; count <= 12; count++) {
            for (const placeholder of featuredLayout(count).placeholders) {
                expect(placeholder.className.startsWith('hidden ')).toBe(true);
            }
        }
    });

    it('completes the last row at md (2 columns) and lg (3 columns) for any count, except a centred lone card at md', () => {
        for (let count = 1; count <= 12; count++) {
            const md = gridSize(count, 'md');
            const lg = gridSize(count, 'lg');
            if (!md.centerLast) expect(md.total % 2, `count ${count} at md`).toBe(0);
            expect(lg.total % 3, `count ${count} at lg`).toBe(0);
        }
    });

    it('lays out cleanly for the configured MAX_FEATURED', () => {
        expect(gridSize(MAX_FEATURED, 'lg').total % 3).toBe(0);
    });

    it('numbers placeholders from the first one after the cards', () => {
        expect(featuredLayout(4).placeholders.map((p) => p.offset)).toEqual([0, 1]);
    });
});
