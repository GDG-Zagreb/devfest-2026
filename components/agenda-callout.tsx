import { ArrowRight, CalendarDays } from 'lucide-react';
import Link from 'next/link';

import { siteConfig } from '@/config/site';

// One dot per column of the agenda, in the same colors as /agenda. The text stays in the normal text color so it
// reads on both themes (the yellow accent alone is too light on the light background).
const STAGES = [
    { label: 'Talks', dot: 'bg-accent-blue' },
    { label: 'Workshops', dot: 'bg-accent-green' },
    { label: 'Builders', dot: 'bg-accent-yellow' },
];

/** Landing page block that points to /agenda. The agenda itself decides what is public, so this only links to it. */
export default function AgendaCallout() {
    return (
        <section id='agenda' className='scroll-mt-20 py-16'>
            <div className='max-w-6xl mx-auto rounded-3xl border border-accent-blue/30 bg-accent-blue/5 p-6 md:p-10'>
                <div className='grid gap-6 md:grid-cols-[1fr_auto] md:items-center'>
                    <div className='space-y-4 text-center md:text-left'>
                        <div className='inline-flex items-center gap-2 px-4 py-2 rounded-full bg-accent-blue/10 border border-accent-blue/30'>
                            <CalendarDays className='w-5 h-5 text-accent-blue' />
                            <span className='text-sm font-semibold uppercase tracking-widest text-gray-800 dark:text-gray-200'>Agenda</span>
                        </div>

                        <h2 className='text-3xl md:text-4xl font-bold text-gray-900 dark:text-gray-100'>See what&rsquo;s on, and when.</h2>

                        <p className='text-lg text-gray-700 dark:text-gray-300 max-w-2xl'>
                            One day, three stages side by side on a single timeline: {siteConfig.event.date}, all times Croatian time. More speakers and sessions are added as they are announced.
                        </p>

                        <ul className='flex flex-wrap items-center justify-center md:justify-start gap-2'>
                            {STAGES.map((stage) => (
                                <li
                                    key={stage.label}
                                    className='inline-flex items-center gap-2 px-3 py-1 rounded-full border border-border bg-background/60 text-sm font-medium text-gray-800 dark:text-gray-200'
                                >
                                    <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${stage.dot}`} />
                                    {stage.label}
                                </li>
                            ))}
                        </ul>
                    </div>

                    <div className='flex justify-center md:justify-end'>
                        <Link
                            href='/agenda'
                            className='inline-flex items-center justify-center gap-3 px-8 h-14 rounded-2xl bg-accent-blue text-white dark:text-brand-black text-xl font-bold transition-opacity hover:opacity-90 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-blue focus-visible:ring-offset-2 focus-visible:ring-offset-background'
                        >
                            View the agenda
                            <ArrowRight className='w-5 h-5' />
                        </Link>
                    </div>
                </div>
            </div>
        </section>
    );
}
