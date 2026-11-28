import type { PublicTimetableItem, Track } from '@/lib/timetable';
import { cn } from '@/lib/utils';
import { formatZagrebClock } from '@/lib/zagreb-time';

/**
 * The conference timetable. Server component, no client JS.
 * Desktop: a CSS grid with one column per track and rows between every start/end time, so items that run
 * longer than one slot simply span rows. Mobile: a plain chronological list with a track label.
 * Expects items from getPublicTimetable(), which already applied the embargo rules.
 */

const COLUMNS: { track: Exclude<Track, 'all'>; label: string }[] = [
    { track: 'talks', label: 'Talks' },
    { track: 'workshops', label: 'Workshops' },
    { track: 'builders', label: 'Builders / Vibers / Talkers' },
];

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
        card: 'border-accent-yellow/30 bg-accent-yellow/5',
        pill: 'bg-accent-yellow/10 border-accent-yellow/20 text-accent-yellow',
        header: 'text-accent-yellow',
    },
};

const trackLabel = (track: Track) => COLUMNS.find((column) => column.track === track)?.label;

function cardClass(item: PublicTimetableItem) {
    if (item.tba) return 'border-dashed border-border bg-muted/30 text-muted-foreground';
    if (item.kind === 'break') return 'border-transparent bg-muted/60 text-muted-foreground';
    if (item.track === 'all' || item.kind === 'general') return 'border-border bg-background';
    return TRACK_STYLE[item.track].card;
}

function ItemBody({ item }: { item: PublicTimetableItem }) {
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
        </div>
    );
}

export function Timetable({ items }: { items: PublicTimetableItem[] }) {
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
                {COLUMNS.map((column, index) => (
                    <div
                        key={column.track}
                        className={cn('px-1 pb-2 text-xs font-bold uppercase tracking-widest', TRACK_STYLE[column.track].header)}
                        style={{ gridColumn: index + 2, gridRow: 1 }}
                    >
                        {column.label}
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
                    const column = COLUMNS.findIndex((candidate) => candidate.track === item.track);
                    return (
                        <div
                            key={item.id}
                            className={cn('rounded-xl border px-3 py-2.5', cardClass(item))}
                            style={{
                                gridColumn: item.track === 'all' ? '2 / 5' : column + 2,
                                gridRow: `${rowOf(item.startTime) + 2} / ${rowOf(item.endTime) + 2}`,
                            }}
                        >
                            <ItemBody item={item} />
                        </div>
                    );
                })}
            </div>

            {/* Mobile list */}
            <ol className='space-y-3 md:hidden'>
                {items.map((item) => (
                    <li key={item.id} className={cn('rounded-xl border px-4 py-3', cardClass(item))}>
                        <div className='mb-1.5 flex flex-wrap items-center gap-2 text-xs'>
                            <span className='font-semibold tabular-nums text-muted-foreground'>
                                {formatZagrebClock(item.startTime)}–{formatZagrebClock(item.endTime)}
                            </span>
                            {item.track !== 'all' && (
                                <span className={cn('rounded-full border px-2 py-0.5 font-semibold', TRACK_STYLE[item.track].pill)}>
                                    {trackLabel(item.track)}
                                </span>
                            )}
                        </div>
                        <ItemBody item={item} />
                    </li>
                ))}
            </ol>
        </>
    );
}
