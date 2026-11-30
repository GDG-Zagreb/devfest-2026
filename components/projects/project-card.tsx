import { Code, ExternalLink } from 'lucide-react';
import Image from 'next/image';

import { QrCode } from '@/components/projects/qr-code';
import type { PublicProject } from '@/lib/projects';

// Links come from attendees: they open in a new tab without handing over this page, and search engines are told they
// are user-submitted.
const LINK_REL = 'noopener noreferrer nofollow ugc';

/** One approved project: screenshot, text, links, and a QR code that opens the live demo. */
export function ProjectCard({ project }: { project: PublicProject }) {
    const host = new URL(project.deployUrl).hostname;

    return (
        <article className='flex flex-col overflow-hidden rounded-2xl border bg-card text-card-foreground shadow-xs'>
            <div className='relative aspect-[16/10] bg-muted'>
                {/* Uploaded screenshots are already resized in the browser and carry a version in the URL. */}
                <Image
                    src={project.screenshotUrl}
                    alt={`Screenshot of ${project.title}`}
                    fill
                    unoptimized
                    sizes='(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw'
                    className='object-cover object-top'
                />
            </div>

            <div className='flex flex-1 flex-col gap-4 p-5'>
                <div>
                    <h2 className='text-xl font-bold leading-snug'>{project.title}</h2>
                    <p className='mt-1 text-sm font-medium text-muted-foreground'>by {project.builderName}</p>
                </div>

                {/* Plain text: line breaks are kept, nothing is interpreted as markup. */}
                <p className='whitespace-pre-line text-sm leading-relaxed text-foreground/90'>{project.description}</p>

                <div className='mt-auto flex items-end justify-between gap-4 pt-2'>
                    <div className='flex flex-col items-start gap-2 text-sm font-semibold'>
                        <a
                            href={project.deployUrl}
                            target='_blank'
                            rel={LINK_REL}
                            className='inline-flex items-center gap-2 rounded-lg bg-accent-blue px-3.5 py-2 text-white transition-opacity hover:opacity-90 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring dark:text-brand-black'
                        >
                            <ExternalLink className='h-4 w-4' aria-hidden />
                            Live demo
                        </a>
                        <a
                            href={project.githubUrl}
                            target='_blank'
                            rel={LINK_REL}
                            className='inline-flex items-center gap-2 rounded-lg border px-3.5 py-2 transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
                        >
                            <Code className='h-4 w-4' aria-hidden />
                            Source on GitHub
                        </a>
                    </div>

                    <a
                        href={project.deployUrl}
                        target='_blank'
                        rel={LINK_REL}
                        aria-label={`Open ${project.title} (${host})`}
                        className='shrink-0 rounded-lg ring-1 ring-border focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
                    >
                        <QrCode value={project.deployUrl} label={`QR code for ${host}`} className='h-28 w-28 rounded-lg' />
                    </a>
                </div>
                <p className='-mt-2 text-right text-xs text-muted-foreground'>Scan to open {host}</p>
            </div>
        </article>
    );
}
