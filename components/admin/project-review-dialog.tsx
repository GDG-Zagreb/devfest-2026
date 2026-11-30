'use client';

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import type { AdminProject } from '@/app/admin/project-actions';
import { ProjectForm, type ProjectFormValues } from '@/components/submit/project-form';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

type Props = {
    /** The project under review, or null when the dialog is closed. */
    project: AdminProject | null;
    onClose: () => void;
    /** The stored screenshot as a data URL, or null when there is none. */
    onLoadScreenshot: (id: string) => Promise<string | null>;
    /** Saves the details; resolves to an error message, or null when saved. */
    onSave: (id: string, values: ProjectFormValues) => Promise<string | null>;
    /** Approves (true) or hides (false); resolves to an error message, or null. */
    onPublish: (id: string, publish: boolean) => Promise<string | null>;
    onDelete: (id: string) => Promise<string | null>;
};

const linkClass = 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 hover:no-underline';

export function ProjectReviewDialog({ project, ...rest }: Props) {
    return (
        <Dialog open={project !== null} onOpenChange={(open) => !open && rest.onClose()}>
            <DialogContent className='max-h-[90vh] max-w-2xl overflow-y-auto p-6'>
                {/* Keyed so the fields and the screenshot reset for each project. */}
                {project && <ReviewForm key={project.id} project={project} {...rest} />}
            </DialogContent>
        </Dialog>
    );
}

function ReviewForm({ project, onClose, onLoadScreenshot, onSave, onPublish, onDelete }: Omit<Props, 'project'> & { project: AdminProject }) {
    const [screenshot, setScreenshot] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const { confirm, confirmDialog } = useConfirm();

    useEffect(() => {
        let current = true;
        void onLoadScreenshot(project.id).then((url) => current && setScreenshot(url));
        return () => {
            current = false;
        };
    }, [project.id, onLoadScreenshot]);

    // `inForm`: the form shows its own error under its buttons, so it is not repeated here.
    const act = async (run: () => Promise<string | null>, { closeAfter, inForm = false }: { closeAfter: boolean; inForm?: boolean }) => {
        setBusy(true);
        setError(null);
        const message = await run();
        setBusy(false);
        if (message && !inForm) setError(message);
        else if (!message && closeAfter) onClose();
        return message;
    };

    return (
        <div className='space-y-5'>
            <div>
                <DialogTitle className='pr-8 text-lg'>{project.title}</DialogTitle>
                <DialogDescription className='mt-1'>
                    {project.needsReview ? 'Needs review. ' : ''}
                    Open both links before you approve: the QR code on /projects opens the live demo.
                </DialogDescription>
            </div>

            {project.problem && (
                <p role='alert' className='rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive'>
                    The site would not show this project: {project.problem} Fix it below, then approve.
                </p>
            )}

            <div className='flex flex-wrap gap-x-6 gap-y-2 text-sm'>
                <a className={linkClass} href={project.deployUrl} target='_blank' rel='noopener noreferrer nofollow'>
                    <ExternalLink className='h-4 w-4' aria-hidden />
                    Open live demo
                </a>
                <a className={linkClass} href={project.githubUrl} target='_blank' rel='noopener noreferrer nofollow'>
                    <ExternalLink className='h-4 w-4' aria-hidden />
                    Open GitHub
                </a>
            </div>

            <ProjectForm
                mode='edit'
                initial={{
                    builderName: project.builderName,
                    title: project.title,
                    description: project.description,
                    email: project.email ?? '',
                    githubUrl: project.githubUrl,
                    deployUrl: project.deployUrl,
                }}
                currentScreenshot={screenshot}
                submitLabel='Save details'
                onSubmit={(values) => act(() => onSave(project.id, values), { closeAfter: false, inForm: true })}
                extraActions={
                    <>
                        {project.isPublishable ? (
                            <Button type='button' variant='outline' disabled={busy} onClick={() => void act(() => onPublish(project.id, false), { closeAfter: true })}>
                                Hide from /projects
                            </Button>
                        ) : (
                            <Button type='button' variant='outline' disabled={busy} onClick={() => void act(() => onPublish(project.id, true), { closeAfter: true })}>
                                Approve and publish
                            </Button>
                        )}
                        <Button
                            type='button'
                            variant='outline'
                            className='text-destructive hover:text-destructive'
                            disabled={busy}
                            onClick={() => {
                                void confirm({
                                    title: `Delete "${project.title}"?`,
                                    description: 'The project is deleted for good, with its email and screenshot. This cannot be undone.',
                                    confirmLabel: 'Delete',
                                    destructive: true,
                                }).then((ok) => {
                                    if (ok) void act(() => onDelete(project.id), { closeAfter: true });
                                });
                            }}
                        >
                            Delete
                        </Button>
                    </>
                }
            />
            {error && (
                <p role='alert' className='text-sm font-medium text-destructive'>
                    {error}
                </p>
            )}
            {confirmDialog}
            {project.email === null && <p className='text-xs text-muted-foreground'>The contact email was deleted. Saving requires entering an email again.</p>}
        </div>
    );
}
