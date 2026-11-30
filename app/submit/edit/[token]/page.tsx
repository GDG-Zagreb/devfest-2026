import type { Metadata } from 'next';

import { EditProject } from '@/components/submit/edit-project';

// The link is a secret: the page is never indexed or cached (see next.config.js for the matching response headers).
export const metadata: Metadata = {
    title: 'Edit your project | DevFest Croatia 2026',
    robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function EditProjectPage({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto mb-10 max-w-2xl text-center'>
                <h1 className='text-4xl font-bold md:text-5xl'>Edit your project</h1>
                <p className='mt-4 text-muted-foreground'>Keep this page&rsquo;s link private: anyone who has it can change your project.</p>
            </div>
            <div className='mx-auto max-w-2xl'>
                <EditProject token={token} />
            </div>
        </section>
    );
}
