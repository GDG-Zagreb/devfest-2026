import type { Metadata } from 'next';

import { SubmitProject } from '@/components/submit/submit-project';
import { eventCodeConfigured, getSubmissionsOpen } from '@/lib/projects';

export const metadata: Metadata = {
    title: 'Submit your project | DevFest Croatia 2026',
    description: 'Builders track: submit your project to get it on the projects page with a QR code.',
};

// Whether submissions are open changes during the event, so this page is built for every request.
export const dynamic = 'force-dynamic';

export default async function SubmitPage() {
    const open = (await getSubmissionsOpen()) && eventCodeConfigured();

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto mb-10 max-w-2xl text-center'>
                <span className='inline-flex items-center rounded-full border border-accent-yellow/40 bg-accent-yellow/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-accent-yellow-text'>
                    Builders track
                </span>
                <h1 className='mt-4 text-4xl font-bold md:text-5xl'>Submit your project</h1>
                <p className='mt-4 text-muted-foreground'>
                    Tell us what you built. After a quick review it goes on the projects page with a QR code, so people can scan it and open your demo.
                </p>
            </div>

            <div className='mx-auto max-w-2xl'>
                <SubmitProject open={open} />
            </div>
        </section>
    );
}
