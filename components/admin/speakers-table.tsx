'use client';

import { useState } from 'react';

import type { AdminSpeaker, SpeakerInput, SpeakerPatch, SpeakerStatus } from '@/app/admin/actions';
import { ScheduleDialog } from '@/components/admin/schedule-dialog';
import { SpeakerFormDialog, type SpeakerFormTarget } from '@/components/admin/speaker-form-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { MAX_FEATURED } from '@/lib/speaker-constants';
import { cn } from '@/lib/utils';
import { formatZagreb } from '@/lib/zagreb-time';

const STATUS: Record<SpeakerStatus, { label: string; className: string }> = {
    live: { label: 'Live', className: 'border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400' },
    scheduled: { label: 'Scheduled', className: 'border-blue-600/30 bg-blue-600/10 text-blue-700 dark:text-blue-400' },
    expired: { label: 'Expired', className: 'border-orange-600/30 bg-orange-600/10 text-orange-700 dark:text-orange-400' },
    hidden: { label: 'Hidden', className: 'border-border bg-muted text-muted-foreground' },
    invalid: { label: 'Check dates', className: 'border-destructive/40 bg-destructive/10 text-destructive' },
};

export function PublishStatusBadge({ status }: { status: SpeakerStatus }) {
    const { label, className } = STATUS[status];
    return <Badge className={cn('whitespace-nowrap', className)}>{label}</Badge>;
}

function scheduleSummary(speaker: AdminSpeaker): string {
    const parts: string[] = [];
    if (speaker.publishAt) parts.push(`from ${formatZagreb(speaker.publishAt)}`);
    if (speaker.unpublishAt) parts.push(`until ${formatZagreb(speaker.unpublishAt)}`);
    return parts.join(' ');
}

type Props = {
    speakers: AdminSpeaker[];
    /** Resolves to an error message, or null when the change was saved. */
    onUpdate: (id: string, patch: SpeakerPatch) => Promise<string | null>;
    /** Create (id null) or edit a speaker's text fields. Resolves to an error message, or null when saved. */
    onSave: (id: string | null, input: SpeakerInput) => Promise<string | null>;
    /** Loads a speaker's stored photo as a data URL for the edit form. */
    onLoadPhoto: (id: string) => Promise<string | null>;
    onRefresh: () => Promise<void>;
};

export function SpeakersTable({ speakers, onUpdate, onSave, onLoadPhoto, onRefresh }: Props) {
    const [busyId, setBusyId] = useState<string | null>(null);
    const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
    const [scheduling, setScheduling] = useState<AdminSpeaker | null>(null);
    const [editing, setEditing] = useState<SpeakerFormTarget | null>(null);

    const featuredCount = speakers.filter((speaker) => speaker.isFeatured).length;

    const change = async (id: string, patch: SpeakerPatch) => {
        setBusyId(id);
        setRowError(null);
        const message = await onUpdate(id, patch);
        if (message) setRowError({ id, message });
        setBusyId(null);
        return message;
    };

    return (
        <div>
            <div className='mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground'>
                <p>
                    {speakers.length} speakers, {featuredCount} of {MAX_FEATURED} featured. Changes show on the site
                    straight away; the public API can lag up to a minute.
                </p>
                <div className='flex gap-2'>
                    <Button variant='outline' size='sm' onClick={() => void onRefresh()}>
                        Refresh
                    </Button>
                    <Button size='sm' onClick={() => setEditing({ mode: 'create' })}>
                        Add speaker
                    </Button>
                </div>
            </div>

            <div className='overflow-x-auto rounded-2xl border'>
                <table className='w-full min-w-[640px] text-left text-sm'>
                    <thead className='border-b bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground'>
                        <tr>
                            <th scope='col' className='px-4 py-3'>Speaker</th>
                            <th scope='col' className='px-4 py-3'>Status</th>
                            <th scope='col' className='px-4 py-3'>Published</th>
                            <th scope='col' className='px-4 py-3'>Featured</th>
                            <th scope='col' className='px-4 py-3'>Schedule</th>
                        </tr>
                    </thead>
                    <tbody>
                        {speakers.map((speaker) => {
                            const busy = busyId === speaker.id;
                            const featureBlocked = !speaker.isFeatured && featuredCount >= MAX_FEATURED;

                            return (
                                <tr key={speaker.id} className='border-b last:border-0 align-top'>
                                    <td className='px-4 py-3'>
                                        <div className='font-semibold'>{speaker.speakerName}</div>
                                        <button
                                            type='button'
                                            className='text-xs font-medium text-accent-blue underline-offset-2 hover:underline'
                                            onClick={() => setEditing({ mode: 'edit', speaker })}
                                        >
                                            Edit details
                                        </button>
                                        <div className='line-clamp-2 max-w-xs text-xs text-muted-foreground'>
                                            {speaker.type ? `${speaker.type}: ` : ''}
                                            {speaker.title}
                                        </div>
                                        {rowError?.id === speaker.id && (
                                            <p role='alert' className='mt-1 max-w-xs text-xs text-destructive'>
                                                {rowError.message}
                                            </p>
                                        )}
                                    </td>
                                    <td className='px-4 py-3'>
                                        <PublishStatusBadge status={speaker.status} />
                                    </td>
                                    <td className='px-4 py-3'>
                                        <Switch
                                            aria-label={`Published: ${speaker.speakerName}`}
                                            checked={speaker.isPublishable}
                                            disabled={busy}
                                            onCheckedChange={(checked) => void change(speaker.id, { isPublishable: checked })}
                                        />
                                    </td>
                                    <td className='px-4 py-3'>
                                        <Switch
                                            aria-label={`Featured: ${speaker.speakerName}`}
                                            title={featureBlocked ? `Already ${MAX_FEATURED} featured. Turn one off first.` : undefined}
                                            checked={speaker.isFeatured}
                                            disabled={busy || featureBlocked}
                                            onCheckedChange={(checked) => void change(speaker.id, { isFeatured: checked })}
                                        />
                                    </td>
                                    <td className='px-4 py-3'>
                                        <Button variant='outline' size='sm' disabled={busy} onClick={() => setScheduling(speaker)}>
                                            {speaker.publishAt || speaker.unpublishAt ? 'Edit' : 'Schedule'}
                                        </Button>
                                        <div className='mt-1 max-w-[12rem] text-xs text-muted-foreground'>
                                            {scheduleSummary(speaker)}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <SpeakerFormDialog target={editing} onClose={() => setEditing(null)} onSave={onSave} onLoadPhoto={onLoadPhoto} />

            <ScheduleDialog
                speaker={scheduling}
                onClose={() => setScheduling(null)}
                onSave={(id, patch) => change(id, patch)}
            />
        </div>
    );
}
