'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Copy, TriangleAlert } from 'lucide-react';

import { submitProject } from '@/app/submit/actions';
import { ProjectForm, type ProjectFormValues } from '@/components/submit/project-form';
import { Button } from '@/components/ui/button';

const STORAGE_KEY = 'devfest-project-edit-token';

// A convenience for the person on this device only: the edit link is remembered so a closed tab does not lose it.
// Storage can be blocked (private windows), so every use is wrapped.
const remember = (token: string) => {
    try {
        localStorage.setItem(STORAGE_KEY, token);
    } catch {}
};
const recall = (): string | null => {
    try {
        return localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
};

export function SubmitProject({ open }: { open: boolean }) {
    const [editPath, setEditPath] = useState<string | null>(null);
    const [saved, setSaved] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        const token = recall();
        // Reading storage must wait until the browser has loaded the page, so it cannot be a lazy initial state.
        if (token) setSaved(`/submit/edit/${token}`);
    }, []);

    if (editPath) {
        const link = `${window.location.origin}${editPath}`;
        return (
            <div className='space-y-6 rounded-2xl border border-green-600/40 bg-green-600/5 p-6'>
                <div className='flex items-start gap-3'>
                    <Check className='mt-1 h-5 w-5 shrink-0 text-green-600' aria-hidden />
                    <div>
                        <h2 className='text-xl font-bold'>Project received</h2>
                        <p className='mt-1 text-sm text-muted-foreground'>
                            It is hidden until an organizer reviews and approves it. Then it appears on the projects page with a QR code.
                        </p>
                    </div>
                </div>

                <div className='space-y-2 rounded-xl border border-amber-600/50 bg-background p-4'>
                    <p className='flex items-center gap-2 text-sm font-semibold'>
                        <TriangleAlert className='h-4 w-4 text-amber-600' aria-hidden />
                        Save your private edit link now
                    </p>
                    <p className='text-sm text-muted-foreground'>
                        It is the only way to fix or withdraw your project, and it is shown once. Anyone with it can edit your project, so keep it to yourself.
                        An edit sends your project back to review.
                    </p>
                    <div className='flex flex-wrap items-center gap-2'>
                        <input readOnly value={link} aria-label='Private edit link' onFocus={(event) => event.target.select()} className='h-10 min-w-0 flex-1 rounded-lg border bg-muted/40 px-3 font-mono text-xs' />
                        <Button
                            type='button'
                            variant='outline'
                            onClick={() => {
                                void navigator.clipboard?.writeText(link).then(() => setCopied(true));
                            }}
                        >
                            <Copy className='mr-2 h-4 w-4' aria-hidden />
                            {copied ? 'Copied' : 'Copy link'}
                        </Button>
                    </div>
                </div>

                <Link href='/projects' className='inline-block text-sm font-semibold underline underline-offset-4'>
                    See the projects page
                </Link>
            </div>
        );
    }

    if (!open) {
        return (
            <div className='rounded-2xl border p-8 text-center'>
                <h2 className='text-xl font-bold'>Submissions are not open right now</h2>
                <p className='mt-2 text-sm text-muted-foreground'>Organizers open them during the event. Ask at the Builders stage.</p>
                {saved && (
                    <p className='mt-4 text-sm'>
                        Already submitted?{' '}
                        <Link href={saved} className='font-semibold underline underline-offset-4'>
                            Open your edit link
                        </Link>
                    </p>
                )}
                <Link href='/projects' className='mt-4 inline-block text-sm font-semibold underline underline-offset-4'>
                    See the projects page
                </Link>
            </div>
        );
    }

    const send = async (values: ProjectFormValues): Promise<string | null> => {
        const result = await submitProject({ ...values, code: values.code ?? '', screenshot: values.screenshot ?? '' });
        if (!result.ok) return result.error;
        remember(result.data.editToken);
        setEditPath(`/submit/edit/${result.data.editToken}`);
        window.scrollTo({ top: 0 });
        return null;
    };

    return (
        <div className='space-y-6'>
            {saved && (
                <p className='rounded-xl border bg-muted/40 px-4 py-3 text-sm'>
                    You already sent a project from this device.{' '}
                    <Link href={saved} className='font-semibold underline underline-offset-4'>
                        Edit or withdraw it
                    </Link>
                    .
                </p>
            )}
            <ProjectForm mode='create' submitLabel='Submit project' onSubmit={send} />
        </div>
    );
}
