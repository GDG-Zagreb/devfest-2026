import type { Metadata } from 'next';

import { LeaderboardList } from '@/components/leaderboard/leaderboard-list';
import { getLeaderboard } from '@/lib/scoring';

export const metadata: Metadata = {
    title: 'Leaderboard | DevFest Croatia 2026',
    description: 'The ranking of the projects built at the Builder stage of DevFest Croatia 2026.',
};

// Cached for a minute and expired whenever a score, a switch or the public projects change.
export const revalidate = 60;

export default async function LeaderboardPage() {
    const { visible, entries } = await getLeaderboard();

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto mb-12 max-w-3xl text-center'>
                <span className='inline-flex items-center rounded-full border border-accent-yellow/40 bg-accent-yellow/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-accent-yellow-text'>
                    Builder stage
                </span>
                <h1 className='mt-4 text-4xl font-bold md:text-5xl'>Leaderboard</h1>
                <p className='mt-4 text-muted-foreground'>The judges score every project on its idea, technical quality, use of Google and AI, polish and demo.</p>
            </div>

            {!visible ? (
                <p className='text-center text-muted-foreground'>The leaderboard will be revealed soon.</p>
            ) : entries.length === 0 ? (
                <p className='text-center text-muted-foreground'>No projects have been scored yet.</p>
            ) : (
                <LeaderboardList entries={entries} />
            )}
        </section>
    );
}
