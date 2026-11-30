'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, Trash2 } from 'lucide-react';

import {
    deleteProject,
    exportProjectsCsv,
    getProjectScreenshot,
    listProjects,
    purgeContactEmails,
    setSubmissionsOpen,
    updateProject,
    type AdminProject,
    type ProjectsAdminData,
} from '@/app/admin/project-actions';
import { useAdmin } from '@/components/admin/admin-shell';
import { emailsPurgedNotice, projectChangeNotice, projectDeletedNotice, submissionsNotice } from '@/components/admin/change-messages';
import { ProjectReviewDialog } from '@/components/admin/project-review-dialog';
import { RefreshButton } from '@/components/admin/refresh-button';
import type { ProjectFormValues } from '@/components/submit/project-form';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import { CONTACT_RETENTION_DAYS } from '@/lib/project-constants';
import { cn } from '@/lib/utils';

const BADGE = {
    live: 'border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400',
    review: 'border-amber-600/40 bg-amber-600/10 text-amber-700 dark:text-amber-400',
    hidden: 'border-border bg-muted text-muted-foreground',
};

const when = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
const hostOf = (url: string) => {
    try {
        return new URL(url).hostname;
    } catch {
        return url;
    }
};

/** The /admin/projects page body: submissions switch, the submitted projects, review, CSV export. */
export function ProjectsPanel() {
    const { getToken, notify } = useAdmin();
    const [data, setData] = useState<ProjectsAdminData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [reviewing, setReviewing] = useState<AdminProject | null>(null);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
    const { confirm, confirmDialog } = useConfirm();

    const load = useCallback(async (): Promise<boolean> => {
        const token = await getToken();
        if (!token) return false;
        const result = await listProjects(token);
        if (result.ok) {
            setData(result.data);
            setError(null);
        } else {
            setError(result.error);
        }
        return result.ok;
    }, [getToken]);

    useEffect(() => {
        // Loading on mount is the point of this effect; the state it sets is the loaded list.
        void load();
    }, [load]);

    /** Runs a server action with a fresh token; resolves to its error message, or null on success. */
    const call = async <T,>(run: (token: string) => Promise<{ ok: true; data: T } | { ok: false; error: string }>): Promise<{ data: T } | { error: string }> => {
        const token = await getToken();
        if (!token) return { error: 'Not signed in.' };
        const result = await run(token);
        return result.ok ? { data: result.data } : { error: result.error };
    };

    const find = (id: string) => data?.projects.find((project) => project.id === id);

    const publish = async (id: string, publish: boolean): Promise<string | null> => {
        // The version of the project the organizer is looking at: the server refuses to approve a newer one.
        const result = await call((token) => updateProject(token, id, { isPublishable: publish, expectedUpdatedAt: find(id)?.updatedAt }));
        if ('error' in result) {
            // Most likely the attendee edited it meanwhile: show what is stored now.
            void load();
            return result.error;
        }
        setData(result.data);
        const after = result.data.projects.find((project) => project.id === id);
        if (after) notify(projectChangeNotice(find(id), after));
        return null;
    };

    const save = async (id: string, values: ProjectFormValues): Promise<string | null> => {
        const { builderName, title, description, email, githubUrl, deployUrl, screenshot } = values;
        const result = await call((token) =>
            updateProject(token, id, { details: { builderName, title, description, email, githubUrl, deployUrl, ...(screenshot && { screenshot }) } })
        );
        if ('error' in result) return result.error;
        setData(result.data);
        const after = result.data.projects.find((project) => project.id === id);
        if (after) {
            notify(projectChangeNotice(find(id), after));
            setReviewing((current) => (current?.id === id ? after : current));
        }
        return null;
    };

    const remove = async (id: string): Promise<string | null> => {
        const title = find(id)?.title;
        const result = await call((token) => deleteProject(token, id));
        if ('error' in result) return result.error;
        setData(result.data);
        notify(projectDeletedNotice(title));
        return null;
    };

    const toggleOpen = async (open: boolean) => {
        const result = await call((token) => setSubmissionsOpen(token, open));
        if ('error' in result) setError(result.error);
        else {
            setData(result.data);
            notify(submissionsNotice(result.data.submissionsOpen, result.data.codeConfigured));
        }
    };

    const quickPublish = async (project: AdminProject, checked: boolean) => {
        if (checked) {
            const ok = await confirm({
                title: `Publish "${project.title}"?`,
                description: `Its QR code will open ${hostOf(project.deployUrl)}. Have you opened the links and checked them?`,
                confirmLabel: 'Publish',
            });
            if (!ok) return;
        }
        setBusyId(project.id);
        setRowError(null);
        const message = await publish(project.id, checked);
        if (message) setRowError({ id: project.id, message });
        setBusyId(null);
    };

    const exportCsv = async () => {
        const result = await call((token) => exportProjectsCsv(token));
        if ('error' in result) {
            setError(result.error);
            return;
        }
        // The file is built in the browser from text the server just returned; nothing is uploaded anywhere.
        const url = URL.createObjectURL(new Blob([`﻿${result.data}`], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'devfest-projects.csv';
        link.click();
        URL.revokeObjectURL(url);
    };

    const purge = async () => {
        const count = data?.projects.filter((project) => project.email).length ?? 0;
        const ok = await confirm({
            title: `Delete all ${count} contact emails?`,
            description: `Do this ${CONTACT_RETENTION_DAYS} days after the event, once scoring is done. Export the CSV first if you still need them. The projects stay. This cannot be undone.`,
            confirmLabel: 'Delete emails',
            destructive: true,
        });
        if (!ok) return;
        const result = await call((token) => purgeContactEmails(token));
        if ('error' in result) setError(result.error);
        else {
            setData(result.data.data);
            notify(emailsPurgedNotice(result.data.deleted));
        }
    };

    const loadScreenshot = useCallback(
        async (id: string): Promise<string | null> => {
            const token = await getToken();
            if (!token) return null;
            const result = await getProjectScreenshot(token, id);
            return result.ok && result.data ? `data:${result.data.contentType};base64,${result.data.base64}` : null;
        },
        [getToken]
    );

    if (!data) {
        return error ? (
            <div role='alert' className='flex flex-wrap items-center gap-3 text-sm text-destructive'>
                <p>{error}</p>
                <Button variant='outline' size='sm' onClick={() => void load()}>
                    Try again
                </Button>
            </div>
        ) : (
            <p className='text-muted-foreground'>Loading…</p>
        );
    }

    const needsReview = data.projects.filter((project) => project.needsReview).length;
    const emails = data.projects.filter((project) => project.email).length;

    return (
        <div>
            <div className='mb-4 rounded-2xl border p-4'>
                <div className='flex flex-wrap items-center justify-between gap-4'>
                    <div className='flex items-center gap-3'>
                        <Switch aria-label='Accept submissions' checked={data.submissionsOpen} onCheckedChange={(checked) => void toggleOpen(checked)} />
                        <div>
                            <p className='text-sm font-semibold'>{data.submissionsOpen ? 'Submissions are open' : 'Submissions are closed'}</p>
                            <p className='text-xs text-muted-foreground'>
                                Attendees send, edit and withdraw projects at /submit with the event code. Switch off at the deadline so nothing shifts while you score.
                            </p>
                        </div>
                    </div>
                    <div className='flex flex-wrap items-center gap-2'>
                        <Button variant='outline' size='sm' onClick={() => void exportCsv()} disabled={data.projects.length === 0}>
                            <Download className='mr-2 h-4 w-4' aria-hidden />
                            Export CSV
                        </Button>
                        <Button variant='outline' size='sm' className='text-destructive hover:text-destructive' onClick={() => void purge()} disabled={emails === 0}>
                            <Trash2 className='mr-2 h-4 w-4' aria-hidden />
                            Delete all emails
                        </Button>
                        <RefreshButton onRefresh={load} />
                    </div>
                </div>
                {!data.codeConfigured && (
                    <p role='alert' className='mt-3 rounded-lg border border-amber-600/40 bg-amber-600/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300'>
                        SUBMIT_CODE is not set on the server, so the form stays closed whatever the switch says. Set it in the environment variables, then redeploy.
                    </p>
                )}
            </div>

            <p className='mb-3 text-sm text-muted-foreground'>
                {data.projects.length} of {data.max} projects{needsReview > 0 ? `, ${needsReview} waiting for review` : ''}. Emails are only visible here; delete them {CONTACT_RETENTION_DAYS} days after the event.
            </p>
            {error && (
                <p role='alert' className='mb-3 text-sm text-destructive'>
                    {error}
                </p>
            )}

            <div className='overflow-x-auto rounded-2xl border'>
                <table className='w-full min-w-[720px] text-left text-sm'>
                    <thead className='border-b bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground'>
                        <tr>
                            <th scope='col' className='px-4 py-3'>Project</th>
                            <th scope='col' className='px-4 py-3'>Links</th>
                            <th scope='col' className='px-4 py-3'>On /projects</th>
                            <th scope='col' className='px-4 py-3'>
                                <span className='sr-only'>Review</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.projects.map((project) => (
                            <tr key={project.id} className='border-b align-top last:border-0'>
                                <td className='px-4 py-3'>
                                    <div className='font-semibold'>{project.title}</div>
                                    <div className='text-xs text-muted-foreground'>
                                        {project.builderName} · {project.email ?? 'email deleted'} · {when.format(project.createdAt)}
                                    </div>
                                    {rowError?.id === project.id && (
                                        <p role='alert' className='mt-1 max-w-xs text-xs text-destructive'>
                                            {rowError.message}
                                        </p>
                                    )}
                                </td>
                                <td className='px-4 py-3 text-xs'>
                                    <a className='inline-flex items-center gap-1 font-medium underline underline-offset-2' href={project.deployUrl} target='_blank' rel='noopener noreferrer nofollow'>
                                        {hostOf(project.deployUrl)}
                                        <ExternalLink className='h-3 w-3' aria-hidden />
                                    </a>
                                    <br />
                                    <a className='inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2' href={project.githubUrl} target='_blank' rel='noopener noreferrer nofollow'>
                                        {project.githubUrl.replace('https://github.com/', '')}
                                        <ExternalLink className='h-3 w-3' aria-hidden />
                                    </a>
                                </td>
                                <td className='px-4 py-3'>
                                    <div className='flex items-center gap-3'>
                                        <Switch
                                            aria-label={`On /projects: ${project.title}`}
                                            checked={project.isPublishable}
                                            disabled={busyId === project.id}
                                            onCheckedChange={(checked) => void quickPublish(project, checked)}
                                        />
                                        <Badge className={cn('whitespace-nowrap', project.isPublishable ? BADGE.live : project.needsReview ? BADGE.review : BADGE.hidden)}>
                                            {project.isPublishable ? 'Live' : project.needsReview ? 'Needs review' : 'Hidden'}
                                        </Badge>
                                    </div>
                                    {project.problem && <p className='mt-1 max-w-[16rem] text-xs text-destructive'>{project.problem}</p>}
                                </td>
                                <td className='whitespace-nowrap px-4 py-3 text-right'>
                                    <Button variant='outline' size='sm' onClick={() => setReviewing(project)}>
                                        Review
                                    </Button>
                                </td>
                            </tr>
                        ))}
                        {data.projects.length === 0 && (
                            <tr>
                                <td colSpan={4} className='px-4 py-8 text-center text-muted-foreground'>
                                    No projects yet. Open submissions and share the event code.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {confirmDialog}
            <ProjectReviewDialog
                project={reviewing ? (find(reviewing.id) ?? reviewing) : null}
                onClose={() => setReviewing(null)}
                onLoadScreenshot={loadScreenshot}
                onSave={save}
                onPublish={publish}
                onDelete={remove}
            />
        </div>
    );
}
