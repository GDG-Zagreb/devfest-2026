import { ExternalLink } from 'lucide-react';
import Image from 'next/image';

import type { LeaderboardEntry } from '@/lib/scoring';
import { SCORE_MAX } from '@/lib/scoring-constants';
import { cn } from '@/lib/utils';

/**
 * The ranking. Projects with the same score share a rank number. Only the fields of a LeaderboardEntry reach it, so there
 * is nothing about individual judges to show even by mistake.
 */
export function LeaderboardList({ entries }: { entries: LeaderboardEntry[] }) {
    return (
        <ol className='mx-auto max-w-3xl space-y-3'>
            {entries.map((entry) => (
                <li
                    key={entry.id}
                    className={cn(
                        'flex items-center gap-4 rounded-2xl border bg-card p-3 pr-5 text-card-foreground sm:gap-5 sm:p-4',
                        entry.rank === 1 && 'border-accent-yellow/70 bg-accent-yellow/10'
                    )}
                >
                    <span
                        aria-label={`Rank ${entry.rank}`}
                        className={cn(
                            'flex h-11 w-11 shrink-0 items-center justify-center rounded-full border text-lg font-bold tabular-nums sm:h-12 sm:w-12 sm:text-xl',
                            entry.rank <= 3 ? 'border-foreground bg-foreground text-background' : 'bg-background'
                        )}
                    >
                        {entry.rank}
                    </span>

                    <div className='relative hidden aspect-[16/10] w-28 shrink-0 overflow-hidden rounded-lg bg-muted sm:block'>
                        <Image src={entry.screenshotUrl} alt='' fill unoptimized sizes='112px' className='object-cover object-top' />
                    </div>

                    <div className='min-w-0 flex-1'>
                        <h2 className='truncate text-lg font-bold leading-snug'>{entry.title}</h2>
                        <p className='truncate text-sm text-muted-foreground'>by {entry.builderName}</p>
                        <a
                            href={entry.deployUrl}
                            target='_blank'
                            rel='noopener noreferrer nofollow ugc'
                            className='mt-1 inline-flex items-center gap-1 text-xs font-semibold underline underline-offset-4 hover:no-underline'
                        >
                            Live demo
                            <ExternalLink className='h-3 w-3' aria-hidden />
                        </a>
                    </div>

                    <div className='shrink-0 text-right'>
                        <p className='text-2xl font-bold tabular-nums sm:text-3xl'>{entry.score.toFixed(2)}</p>
                        <p className='text-xs text-muted-foreground'>out of {SCORE_MAX}</p>
                    </div>
                </li>
            ))}
        </ol>
    );
}
