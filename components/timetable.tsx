'use client';

import { useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight, ChevronDown } from 'lucide-react';

import { accents, SpeakerDetails } from '@/components/speakers/speaker-tile';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import type { PublicTimetableItem, Track } from '@/lib/timetable';
import { alignGuidedStarts } from '@/lib/timetable-grid';
import type { StageNames } from '@/lib/timetable-constants';
import { cn } from '@/lib/utils';
import { formatZagrebClock } from '@/lib/zagreb-time';

/**
 * The conference agenda (grid of sessions). A client component only for the details modal: an item that links
 * to a live speaker opens their photo, bio and talk description.
 * Desktop: a CSS grid with one column per track and rows between every start/end time, so items that run
 * longer than one slot simply span rows. Mobile: a plain chronological list with a track label.
 * Expects items from getPublicTimetable(), which already applied the embargo rules.
 */

const TRACKS: Exclude<Track, 'all'>[] = ['talks', 'workshops', 'builders'];

// Static class names so Tailwind can see them at build time.
const TRACK_STYLE: Record<Exclude<Track, 'all'>, { card: string; pill: string; header: string }> = {
    talks: {
        card: 'border-accent-blue/25 bg-accent-blue/5',
        pill: 'bg-accent-blue/10 border-accent-blue/20 text-accent-blue',
        header: 'text-accent-blue',
    },
    workshops: {
        card: 'border-accent-green/25 bg-accent-green/5',
        pill: 'bg-accent-green/10 border-accent-green/20 text-accent-green',
        header: 'text-accent-green',
    },
    builders: {
        // The yellow itself is too light for text on the light theme, so text uses its own token; the card tint is
        // stronger than the other columns' because a pale yellow barely shows against the page.
        card: 'border-accent-yellow/60 bg-accent-yellow/15 dark:border-accent-yellow/40 dark:bg-accent-yellow/10',
        pill: 'bg-accent-yellow/15 border-accent-yellow/40 text-accent-yellow-text',
        header: 'text-accent-yellow-text',
    },
};

function cardClass(item: PublicTimetableItem) {
    if (item.tba) return 'border-dashed border-border bg-muted/30 text-muted-foreground';
    if (item.kind === 'break') return 'border-transparent bg-muted/60 text-muted-foreground';
    // Only full-width items are neutral. A general item inside a stage column (e.g. a builders task) takes that stage's colors.
    if (item.track === 'all') return 'border-border bg-background';
    return TRACK_STYLE[item.track].card;
}

// One accent per column, matching the card colors.
const ACCENT_INDEX: Record<Track, number> = { talks: 0, workshops: 1, builders: 2, all: 3 };

/** A card. Items with a speaker profile are buttons that open the modal; the rest are plain boxes. */
function ItemCard({
    item,
    className,
    style,
    onOpen,
    children,
}: {
    item: PublicTimetableItem;
    className: string;
    style?: CSSProperties;
    onOpen: (item: PublicTimetableItem) => void;
    children: ReactNode;
}) {
    if (!item.speaker) {
        return (
            <div className={className} style={style}>
                {children}
            </div>
        );
    }

    return (
        <button
            type='button'
            onClick={() => onOpen(item)}
            aria-label={`${item.title}, ${item.presenter?.name ?? 'speaker'}: show details`}
            className={cn(
                className,
                // pr-8 keeps the text clear of the arrow in the corner.
                'group relative pr-8 text-left transition-colors hover:border-foreground/30 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
            )}
            style={style}
        >
            {children}
            <ArrowUpRight
                className='absolute right-2 top-2 h-3.5 w-3.5 text-muted-foreground/60 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5'
                aria-hidden
            />
        </button>
    );
}

function ItemBody({ item, starts = false }: { item: PublicTimetableItem; /** Also list the guided starts (the mobile list, or a start that is not on the grid). */ starts?: boolean }) {
    const centered = item.kind === 'break' || (item.track === 'all' && item.kind === 'general');

    return (
        <div className={cn(centered && 'text-center')}>
            <p className={cn('text-sm font-semibold leading-snug', item.tba && 'font-medium italic')}>{item.title}</p>
            {item.presenter && (
                <p className='mt-1 text-xs text-muted-foreground'>
                    {item.presenter.name}
                    {item.presenter.role ? ` · ${item.presenter.role}` : ''}
                </p>
            )}
            {item.description && <p className='mt-1 text-xs text-muted-foreground'>{item.description}</p>}
            {starts && <GuidedStartChips item={item} />}
        </div>
    );
}

const stayText = (item: PublicTimetableItem) => `Stay as long as you like, until ${formatZagrebClock(item.endTime)}.`;

/** The guided starts as a line of times, for places where they cannot sit beside the grid rows. */
function GuidedStartChips({ item }: { item: PublicTimetableItem }) {
    if (!item.guidedStarts?.length) return null;
    return (
        <div className='mt-2 space-y-1.5'>
            <div className='flex flex-wrap items-center gap-1.5 text-xs'>
                <span className='font-semibold'>Guided starts</span>
                {item.guidedStarts.map((start) => (
                    <span key={start} className='rounded-full border border-current/20 bg-background/60 px-2 py-0.5 font-medium tabular-nums'>
                        {formatZagrebClock(start)}
                    </span>
                ))}
            </div>
            <p className='text-xs text-muted-foreground'>{stayText(item)}</p>
        </div>
    );
}

/**
 * The card of an item people can join at several points, laid out on the grid's own rows (a CSS subgrid): every row
 * starts with its "Guided start" marker, so each marker sits level with the slot it belongs to (the talk slot next to
 * it), and a dashed line runs down to the end time with "stay as long as you like". The title and presenter sit under
 * the first marker. The card stays one item, so there is still one session to rate.
 */
function GuidedRows({ item, rows, span }: { item: PublicTimetableItem; rows: number[]; span: number }) {
    const firstMarker = Math.min(...rows);
    return (
        <>
            {Array.from({ length: span }, (_, row) => {
                const marker = rows.includes(row);
                const last = row === span - 1;
                const body = row === 0 ? <ItemBody item={item} /> : null;
                return (
                    <div key={row} className='relative flex min-w-0 flex-col' style={{ gridRow: row + 1 }}>
                        {row >= firstMarker ? (
                            // Everything of the rail lives in this box, so the dashed line sits beside the text, never through
                            // it. It starts at the dot of the first start and runs to the bottom (-bottom-2 bridges the row gap).
                            <div className='relative flex flex-1 flex-col'>
                                <span
                                    aria-hidden
                                    className={cn('absolute left-[4px] w-px border-l border-dashed border-foreground/40', last ? 'bottom-4' : '-bottom-2')}
                                    style={{ top: row === firstMarker ? '0.55rem' : 0 }}
                                />
                                {marker && (
                                    <p className='relative pl-5 text-xs font-semibold'>
                                        <span aria-hidden className='absolute left-0 top-[0.2rem] h-2.5 w-2.5 rounded-full border-2 border-foreground/70 bg-background' />
                                        Guided start <span className='font-medium tabular-nums text-muted-foreground'>{formatZagrebClock(item.guidedStarts![rows.indexOf(row)])}</span>
                                    </p>
                                )}
                                {body && <div className='mt-1.5 pl-5'>{body}</div>}
                                {last && (
                                    <p className='relative mt-auto pl-5 pt-2 text-xs text-muted-foreground'>
                                        <ChevronDown aria-hidden className='absolute -left-px bottom-[0.1rem] h-3 w-3 text-foreground/50' />
                                        {stayText(item)}
                                    </p>
                                )}
                            </div>
                        ) : (
                            body
                        )}
                    </div>
                );
            })}
        </>
    );
}

export function Timetable({ items, stageNames }: { items: PublicTimetableItem[]; stageNames: StageNames }) {
    const [selected, setSelected] = useState<PublicTimetableItem | null>(null);

    if (items.length === 0) {
        return <p className='text-center text-muted-foreground'>The timetable will be published soon.</p>;
    }

    // Row boundaries: every distinct start and end time, in order. Row i sits between point i and i + 1.
    const points = Array.from(
        new Set(items.flatMap((item) => [Date.parse(item.startTime), Date.parse(item.endTime)]))
    ).sort((a, b) => a - b);
    const rowOf = (iso: string) => points.indexOf(Date.parse(iso));
    const clock = (instant: number) => formatZagrebClock(new Date(instant).toISOString());

    return (
        <>
            {/* Desktop grid */}
            <div
                className='hidden gap-2 md:grid'
                style={{
                    gridTemplateColumns: '5.5rem repeat(3, minmax(0, 1fr))',
                    gridTemplateRows: `auto repeat(${points.length - 1}, minmax(3.25rem, auto))`,
                }}
            >
                <div aria-hidden />
                {TRACKS.map((track, index) => (
                    <div
                        key={track}
                        className={cn('px-1 pb-2 text-center text-xs font-bold uppercase tracking-widest', TRACK_STYLE[track].header)}
                        style={{ gridColumn: index + 2, gridRow: 1 }}
                    >
                        {stageNames[track]}
                    </div>
                ))}

                {points.slice(0, -1).map((point, row) => (
                    <div
                        key={point}
                        className='pt-3 text-xs font-semibold tabular-nums text-muted-foreground'
                        style={{ gridColumn: 1, gridRow: row + 2 }}
                    >
                        {clock(point)}
                    </div>
                ))}

                {items.map((item) => {
                    const column = TRACKS.indexOf(item.track as Exclude<Track, 'all'>);
                    // Each guided start beside its slot when they all fall on the grid's rows; else a plain list of times.
                    const guidedRows = alignGuidedStarts(item, points);
                    return (
                        <ItemCard
                            key={item.id}
                            item={item}
                            onOpen={setSelected}
                            className={cn('rounded-xl border px-3 py-2.5', cardClass(item), guidedRows && 'grid grid-rows-subgrid')}
                            style={{
                                gridColumn: item.track === 'all' ? '2 / 5' : column + 2,
                                gridRow: `${rowOf(item.startTime) + 2} / ${rowOf(item.endTime) + 2}`,
                            }}
                        >
                            {guidedRows ? (
                                <GuidedRows item={item} rows={guidedRows} span={rowOf(item.endTime) - rowOf(item.startTime)} />
                            ) : (
                                <ItemBody item={item} starts />
                            )}
                        </ItemCard>
                    );
                })}
            </div>

            {/* Mobile list */}
            <ol className='space-y-3 md:hidden'>
                {items.map((item) => (
                    <li key={item.id}>
                        <ItemCard
                            item={item}
                            onOpen={setSelected}
                            className={cn('block w-full rounded-xl border px-4 py-3', cardClass(item))}
                        >
                            <div className='mb-1.5 flex flex-wrap items-center gap-2 text-xs'>
                                <span className='font-semibold tabular-nums text-muted-foreground'>
                                    {formatZagrebClock(item.startTime)}–{formatZagrebClock(item.endTime)}
                                </span>
                                {item.track !== 'all' && (
                                    <span className={cn('rounded-full border px-2 py-0.5 font-semibold', TRACK_STYLE[item.track].pill)}>
                                        {stageNames[item.track]}
                                    </span>
                                )}
                            </div>
                            <ItemBody item={item} starts />
                        </ItemCard>
                    </li>
                ))}
            </ol>

            <Dialog open={selected !== null} onOpenChange={(open) => !open && setSelected(null)}>
                <DialogContent>
                    {selected?.speaker && (
                        <SpeakerDetails speaker={selected.speaker} accent={accents[ACCENT_INDEX[selected.track]]} />
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
