import type { Metadata } from 'next';

import { ProjectCard } from '@/components/projects/project-card';
import { getPublicProjects } from '@/lib/projects';

export const metadata: Metadata = {
    title: 'Projects | DevFest Croatia 2026',
    description: 'Projects built by the Builders track of DevFest Croatia 2026. Scan a QR code to open the live demo.',
};

// The list is cached under the "projects" tag and expired whenever an organizer or an attendee changes it; the
// time limit is only a safety net.
export const revalidate = 60;

export default async function ProjectsPage() {
    const projects = await getPublicProjects();

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto mb-12 max-w-3xl text-center'>
                <span className='inline-flex items-center rounded-full border border-accent-yellow/40 bg-accent-yellow/15 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-accent-yellow-text'>
                    Builders track
                </span>
                <h1 className='mt-4 text-4xl font-bold md:text-5xl'>Projects</h1>
                <p className='mt-4 text-muted-foreground'>
                    What the builders made at DevFest Croatia 2026. Scan a QR code to open the live demo on your phone.
                </p>
            </div>

            {projects.length === 0 ? (
                <p className='text-center text-muted-foreground'>Projects will appear here as builders submit them.</p>
            ) : (
                <ul className='mx-auto grid max-w-6xl gap-6 sm:grid-cols-2 lg:grid-cols-3'>
                    {projects.map((project) => (
                        <li key={project.id}>
                            <ProjectCard project={project} />
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
