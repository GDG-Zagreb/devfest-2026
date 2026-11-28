import type { Metadata } from 'next';

import { Timetable } from '@/components/timetable';
import { getPublicTimetable, getStageNames } from '@/lib/timetable';

export const metadata: Metadata = {
    title: 'Agenda | DevFest Croatia 2026',
    description: 'The timetable of DevFest Croatia 2026: talks, workshops and the Builders track on 5 December.',
};

// Items can be switched on over time (and speakers publish on a schedule), so re-render at most once a minute.
export const revalidate = 60;

export default async function AgendaPage() {
    const [items, stageNames] = await Promise.all([getPublicTimetable(), getStageNames()]);

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto mb-12 max-w-3xl text-center'>
                <span className='inline-flex items-center rounded-full border border-accent-blue/20 bg-accent-blue/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-accent-blue'>
                    DevFest Croatia 2026
                </span>
                <h1 className='mt-4 text-4xl font-bold md:text-5xl'>Agenda</h1>
                <p className='mt-4 text-muted-foreground'>
                    5 December 2026, all times Croatian time. More speakers and sessions will be announced soon.
                </p>
            </div>

            <div className='mx-auto max-w-6xl'>
                <Timetable items={items} stageNames={stageNames} />
            </div>
        </section>
    );
}
