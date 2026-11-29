import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * Display-side formatting for speaker bios and talk descriptions. The stored text stays plain; organizers can
 * use a little markup and a long single block is split into readable paragraphs automatically:
 *
 *  - blank line = new paragraph, a single line break stays a line break
 *  - lines starting with "- ", "* " or "1. " = list
 *  - **bold**, *italic*, [label](https://link)
 *
 * Everything is rendered as React elements (never as HTML), and only http(s) links are linked.
 */

export type RichBlock =
    | { kind: 'paragraph'; lines: string[] }
    | { kind: 'list'; ordered: boolean; items: string[] };

const BULLET = /^\s*[-*•]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

// A long text with no structure is cut into paragraphs of roughly this size, on sentence boundaries.
const WALL_OF_TEXT = 380;
const TARGET_PARAGRAPH = 320;
const MIN_PARAGRAPH = 160;
// Case sensitive on purpose: with the `i` flag an ordinary sentence ending in "no." would count as an abbreviation.
const ABBREVIATION = /(?:\b[Ee]\.g|\b[Ii]\.e|\bDr|\bMr|\bMs|\bMrs|\bProf|\b[Vv]s|\b[Ee]tc|\bInc|\bLtd|\bNo)\.$/;
// A sentence ends at . ! or ? (plus an optional closing quote or bracket) followed by whitespace and a capital or digit.
// No lookbehind: Safari before 16.4 fails to parse a regex that has one, which would break every page using this file.
const SENTENCE_END = /[.!?]["”')\]]?\s+(?=["“‘(]?[A-Z0-9])/g;

function splitSentences(text: string): string[] {
    const pieces: string[] = [];
    let start = 0;
    SENTENCE_END.lastIndex = 0;
    for (let match = SENTENCE_END.exec(text); match; match = SENTENCE_END.exec(text)) {
        pieces.push(text.slice(start, match.index + match[0].trimEnd().length));
        start = match.index + match[0].length;
    }
    pieces.push(text.slice(start));
    const sentences: string[] = [];
    for (const piece of pieces) {
        const previous = sentences[sentences.length - 1];
        if (previous !== undefined && ABBREVIATION.test(previous)) sentences[sentences.length - 1] = `${previous} ${piece}`;
        else sentences.push(piece);
    }
    return sentences;
}

/** Cuts one long run of sentences into paragraphs. Short text is returned untouched. */
function breakWallOfText(text: string): string[] {
    if (text.length < WALL_OF_TEXT) return [text];

    const paragraphs: string[] = [];
    let current = '';
    for (const sentence of splitSentences(text)) {
        if (current && current.length >= MIN_PARAGRAPH && current.length + sentence.length > TARGET_PARAGRAPH) {
            paragraphs.push(current);
            current = sentence;
        } else {
            current = current ? `${current} ${sentence}` : sentence;
        }
    }
    if (current) paragraphs.push(current);
    return paragraphs;
}

/** Pure parser, exported for tests. */
export function parseRichText(text: string | undefined): RichBlock[] {
    const source = (text ?? '').replace(/\r\n?/g, '\n').trim();
    if (!source) return [];

    const blocks: RichBlock[] = [];
    const chunks = source.split(/\n{2,}/);
    // Only a text the author did not structure at all gets cut up automatically.
    const unstructured = chunks.length === 1 && !source.includes('\n') && !BULLET.test(source) && !NUMBERED.test(source);

    for (const chunk of chunks) {
        if (unstructured) {
            for (const paragraph of breakWallOfText(chunk)) blocks.push({ kind: 'paragraph', lines: [paragraph] });
            continue;
        }

        let paragraph: string[] = [];
        let list: { ordered: boolean; items: string[] } | null = null;
        const flush = () => {
            if (paragraph.length) blocks.push({ kind: 'paragraph', lines: paragraph });
            if (list) blocks.push({ kind: 'list', ...list });
            paragraph = [];
            list = null;
        };

        for (const raw of chunk.split('\n')) {
            const line = raw.trim();
            if (!line) continue;
            const bullet = BULLET.exec(line);
            const numbered = bullet ? null : NUMBERED.exec(line);
            const item = bullet?.[1] ?? numbered?.[1];

            if (item !== undefined) {
                const ordered = Boolean(numbered);
                if (paragraph.length || (list && list.ordered !== ordered)) flush();
                list ??= { ordered, items: [] };
                list.items.push(item.trim());
            } else {
                if (list) flush();
                paragraph.push(line);
            }
        }
        flush();
    }
    return blocks;
}

const INLINE = /(\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;

function renderInline(text: string): ReactNode[] {
    return text.split(INLINE).map((part, index) => {
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return <strong key={index}>{part.slice(2, -2)}</strong>;
        if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return <em key={index}>{part.slice(1, -1)}</em>;
        const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(part);
        if (link) {
            return (
                <a key={index} href={link[2]} target='_blank' rel='noopener noreferrer' className='font-medium underline underline-offset-2'>
                    {link[1]}
                </a>
            );
        }
        return part;
    });
}

function renderLines(lines: string[]): ReactNode[] {
    return lines.flatMap((line, index) => (index === 0 ? [renderInline(line)] : [<br key={`br-${index}`} />, renderInline(line)]));
}

// Extra props (id, ref, aria-*) are forwarded so it can be the child of a Radix `asChild` description.
export function RichText({ text, className, ...rest }: { text: string | undefined } & ComponentProps<'div'>) {
    const blocks = parseRichText(text);
    if (blocks.length === 0) return null;

    return (
        <div {...rest} className={cn('space-y-3', className)}>
            {blocks.map((block, index) =>
                block.kind === 'paragraph' ? (
                    <p key={index}>{renderLines(block.lines)}</p>
                ) : block.ordered ? (
                    <ol key={index} className='list-decimal space-y-1 pl-5'>
                        {block.items.map((item, i) => (
                            <li key={i}>{renderInline(item)}</li>
                        ))}
                    </ol>
                ) : (
                    <ul key={index} className='list-disc space-y-1 pl-5'>
                        {block.items.map((item, i) => (
                            <li key={i}>{renderInline(item)}</li>
                        ))}
                    </ul>
                )
            )}
        </div>
    );
}
