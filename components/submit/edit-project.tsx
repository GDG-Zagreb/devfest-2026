'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { loadProjectForEdit, updateMyProject, withdrawMyProject, type EditableProject } from '@/app/submit/actions';
import { ProjectForm, type ProjectFormValues } from '@/components/submit/project-form';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';

type View =
    | { kind: 'loading' }
    | { kind: 'invalid'; message: string }
    | { kind: 'ready'; project: EditableProject }
    | { kind: 'done'; message: string };

const notice = 'rounded-xl border px-4 py-3 text-sm';

/** The private edit page: change or withdraw a project. The token only ever goes to the server actions. */
export function EditProject({ token }: { token: string }) {
    const [view, setView] = useState<View>({ kind: 'loading' });
    const [withdrawError, setWithdrawError] = useState<string | null>(null);
    const { confirm, confirmDialog } = useConfirm();

    useEffect(() => {
        let current = true;
        void loadProjectForEdit(token).then((result) => {
            if (current) setView(result.ok ? { kind: 'ready', project: result.data } : { kind: 'invalid', message: result.error });
        });
        return () => {
            current = false;
        };
    }, [token]);

    if (view.kind === 'loading') return <p className='text-center text-muted-foreground'>Loading…</p>;

    if (view.kind === 'invalid') {
        return (
            <div role='alert' className='rounded-2xl border border-destructive/40 p-8 text-center'>
                <p className='font-semibold'>{view.message}</p>
                <p className='mt-1 text-sm text-muted-foreground'>Check that you opened the whole link, or ask an organizer.</p>
            </div>
        );
    }

    if (view.kind === 'done') {
        return (
            <div className='rounded-2xl border p-8 text-center'>
                <p className='font-semibold'>{view.message}</p>
                <Link href='/projects' className='mt-3 inline-block text-sm font-semibold underline underline-offset-4'>
                    See the projects page
                </Link>
            </div>
        );
    }

    const { project } = view;

    if (!project.open) {
        return (
            <div className='space-y-4'>
                <p className={`${notice} border-amber-600/50`}>
                    Submissions are closed, so this project can no longer be changed here. Ask an organizer if something needs fixing.
                </p>
                <div className='rounded-2xl border p-6'>
                    <h2 className='text-xl font-bold'>{project.title}</h2>
                    <p className='mt-1 text-sm text-muted-foreground'>by {project.builderName}</p>
                    <p className='mt-1 text-sm font-medium'>{project.state === 'live' ? 'Live on the projects page.' : 'Waiting for review.'}</p>
                </div>
            </div>
        );
    }

    const save = async (values: ProjectFormValues): Promise<string | null> => {
        const result = await updateMyProject(token, { ...values });
        if (!result.ok) return result.error;
        setView({
            kind: 'done',
            message: result.data.wasLive
                ? 'Saved. Your project is hidden from the projects page until an organizer approves the changes.'
                : 'Saved. Your project is waiting for an organizer to review it.',
        });
        return null;
    };

    const withdraw = async () => {
        const ok = await confirm({
            title: 'Withdraw your project?',
            description: 'It is deleted, with your email and screenshot, and this cannot be undone.',
            confirmLabel: 'Withdraw project',
            destructive: true,
        });
        if (!ok) return;
        setWithdrawError(null);
        const result = await withdrawMyProject(token);
        if (result.ok) setView({ kind: 'done', message: 'Your project was withdrawn and deleted.' });
        else setWithdrawError(result.error);
    };

    return (
        <div className='space-y-6'>
            <p className={`${notice} ${project.state === 'live' ? 'border-green-600/40' : 'border-amber-600/50'}`}>
                {project.state === 'live'
                    ? 'Your project is live on the projects page. If you save changes, it is hidden until an organizer approves them again.'
                    : 'Your project is waiting for an organizer to review it.'}
            </p>

            <ProjectForm
                mode='edit'
                initial={project}
                currentScreenshot={project.screenshot ? `data:${project.screenshot.contentType};base64,${project.screenshot.base64}` : null}
                submitLabel='Save changes'
                onSubmit={save}
                extraActions={
                    <Button type='button' variant='outline' onClick={() => void withdraw()} className='text-destructive hover:text-destructive'>
                        Withdraw project
                    </Button>
                }
            />
            {withdrawError && (
                <p role='alert' className='text-sm font-medium text-destructive'>
                    {withdrawError}
                </p>
            )}
            {confirmDialog}
        </div>
    );
}
