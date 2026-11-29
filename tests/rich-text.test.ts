import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { parseRichText, RichText, type RichBlock } from '@/components/rich-text';

const paragraph = (...lines: string[]): RichBlock => ({ kind: 'paragraph', lines });

const WALL =
    'More than 1,000,000 connected home appliances and their mobile apps generate a constant stream of device and usage data. For years, turning that data into insight depended on more than 350 hand-written BigQuery scheduled queries, separate ETL work for every new appliance model, and analysts who had to know exactly where each piece of data lived. There was no version history and no lineage. The same KPIs were rebuilt slightly differently by different teams, and data problems were usually spotted by stakeholders before engineers found them. Adding a new product or data source got slower and riskier every time. This talk tells how we replaced that with a data platform built from scratch on Google Cloud, with every resource defined in Terraform. You will leave with a practical blueprint for building a scalable, maintainable and cost-efficient data platform on GCP.';

describe('parseRichText: structure', () => {
    it('returns nothing for empty input', () => {
        expect(parseRichText(undefined)).toEqual([]);
        expect(parseRichText('')).toEqual([]);
        expect(parseRichText('  \n \n ')).toEqual([]);
    });

    it('a blank line starts a new paragraph, a single newline stays a line break', () => {
        expect(parseRichText('one\ntwo\n\nthree')).toEqual([paragraph('one', 'two'), paragraph('three')]);
    });

    it('understands Windows line endings', () => {
        expect(parseRichText('a\r\n\r\nb')).toEqual([paragraph('a'), paragraph('b')]);
    });

    it('parses bullet lists in -, * and • styles, between paragraphs', () => {
        expect(parseRichText('Intro\n- a\n* b\n• c\n\nOutro')).toEqual([
            paragraph('Intro'),
            { kind: 'list', ordered: false, items: ['a', 'b', 'c'] },
            paragraph('Outro'),
        ]);
    });

    it('parses numbered lists with "." and ")"', () => {
        expect(parseRichText('1. a\n2) b')).toEqual([{ kind: 'list', ordered: true, items: ['a', 'b'] }]);
    });

    it('starts a new list when the list style changes', () => {
        expect(parseRichText('- a\n1. b')).toEqual([
            { kind: 'list', ordered: false, items: ['a'] },
            { kind: 'list', ordered: true, items: ['b'] },
        ]);
    });
});

describe('parseRichText: long unstructured text', () => {
    const blocks = parseRichText(WALL);
    const texts = blocks.map((block) => (block.kind === 'paragraph' ? block.lines[0] : ''));

    it('is cut into several paragraphs', () => {
        expect(blocks.length).toBeGreaterThanOrEqual(3);
        expect(blocks.every((block) => block.kind === 'paragraph')).toBe(true);
    });

    it('loses no text', () => {
        expect(texts.join(' ')).toBe(WALL);
    });

    it('does not leave a tiny orphan paragraph', () => {
        expect(texts.every((text) => text.length >= 80)).toBe(true);
    });

    it('leaves short text alone', () => {
        expect(parseRichText('Short bio. Two sentences.')).toEqual([paragraph('Short bio. Two sentences.')]);
    });

    it('does not re-split text the author already structured', () => {
        const long = 'A. ' + 'x'.repeat(500);
        expect(parseRichText(`${long}\n\nSecond.`)).toEqual([paragraph(long), paragraph('Second.')]);
        expect(parseRichText(`${long}\nsecond line`)).toEqual([paragraph(long, 'second line')]);
    });

    it('does not break after abbreviations such as "e.g." or "Dr."', () => {
        const text = 'We use tools, e.g. Terraform. ' + 'Filler sentence here. '.repeat(25) + 'Ask Dr. Smith about it. ' + 'More filler text goes here. '.repeat(10);
        const parts = parseRichText(text).map((block) => (block.kind === 'paragraph' ? block.lines[0] : ''));
        for (const part of parts) {
            expect(part.endsWith('e.g.')).toBe(false);
            expect(part.endsWith('Dr.')).toBe(false);
        }
    });
});

describe('parseRichText: sentence splitting details', () => {
    const LONG = (tail: string) => `${'A sentence that goes on for a while to be long. '.repeat(8)}${tail}`;

    it('an ordinary sentence ending in "no." is still a sentence end (abbreviations are case sensitive)', () => {
        const first = `${'word '.repeat(70)}so the answer is no.`;
        const second = `Next ${'word '.repeat(70)}ends here.`;
        const blocks = parseRichText(`${first} ${second}`);
        expect(blocks).toEqual([paragraph(first), paragraph(second)]);
    });

    it('but "No." with a capital stays glued to what follows, like "Dr." or "e.g."', () => {
        const blocks = parseRichText(`${'word '.repeat(70)}see No. 5 for details and more ${'word '.repeat(70)}ends here.`);
        expect(blocks).toHaveLength(1);
    });

    it('the component file has no regex lookbehind: Safari before 16.4 cannot parse one, which breaks the whole page', async () => {
        const { readFileSync } = await import('node:fs');
        expect(readFileSync('components/rich-text.tsx', 'utf8')).not.toContain('(?<');
    });
});

describe('RichText rendering', () => {
    const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text }));

    it('renders nothing for empty text', () => {
        expect(html('')).toBe('');
    });

    it('renders paragraphs, lists and inline formatting as elements', () => {
        const out = html('Hello **bold** and *italic*\n\n- one\n- two');
        expect(out).toContain('<p>Hello <strong>bold</strong> and <em>italic</em></p>');
        expect(out).toContain('<ul');
        expect(out).toContain('<li>one</li>');
    });

    it('turns http(s) links into safe external links', () => {
        const out = html('See [the site](https://example.com/a?b=1)');
        expect(out).toContain('href="https://example.com/a?b=1"');
        expect(out).toContain('target="_blank"');
        expect(out).toContain('rel="noopener noreferrer"');
    });

    it('does not link javascript: or data: URLs', () => {
        expect(html('[x](javascript:alert(1))')).not.toContain('<a');
        expect(html('[x](data:text/html;base64,AAAA)')).not.toContain('<a');
    });

    it('escapes HTML typed by an organizer instead of rendering it', () => {
        const out = html('<script>alert(1)</script> <img src=x onerror=alert(1)>');
        expect(out).not.toContain('<script');
        expect(out).not.toContain('<img');
        expect(out).toContain('&lt;script&gt;');
    });

    it('forwards extra props (needed when it is the child of a Radix asChild description)', () => {
        const out = renderToStaticMarkup(createElement(RichText, { text: 'x', id: 'desc', className: 'mt-3' }));
        expect(out).toContain('id="desc"');
        expect(out).toContain('mt-3');
    });
});
