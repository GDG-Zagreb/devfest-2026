/**
 * Layout rules of the landing page "Featured speakers" grid (1 column on mobile, 2 from md, 3 from lg).
 * Pure and independent of MAX_FEATURED, so changing that constant needs nothing else.
 */

export type PlaceholderLayout = {
    /** Offset from the last real card: 0 is the first placeholder after the cards. */
    offset: number;
    /** Tailwind visibility classes. Mobile never shows placeholders, so they never add scrolling. */
    className: string;
};

export function featuredLayout(count: number): { centerLast: boolean; placeholders: PlaceholderLayout[] } {
    // With 3 or 5 speakers the last card sits alone in the 2-column row: centre it instead of adding a placeholder.
    const centerLast = count >= 3 && count % 2 === 1;
    // Placeholders only complete the last row of each layout.
    const mdFill = centerLast ? 0 : (2 - (count % 2)) % 2;
    const lgFill = (3 - (count % 3)) % 3;

    const placeholders = Array.from({ length: Math.max(mdFill, lgFill) }, (_, offset) => ({
        offset,
        className:
            offset < mdFill && offset < lgFill
                ? 'hidden md:grid'
                : offset < mdFill
                  ? 'hidden md:grid lg:hidden'
                  : 'hidden lg:grid',
    }));
    return { centerLast, placeholders };
}
