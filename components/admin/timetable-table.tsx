'use client';

import { useState } from 'react';

import type { AdminTimetableItem, TimetableAdminData, TimetablePatch } from '@/app/admin/timetable-actions';
import { StageNamesForm } from '@/components/admin/stage-names-form';
import { TimetableItemDialog } from '@/components/admin/timetable-item-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import type { StageNames } from '@/lib/timetable-constants';
import { cn } from '@/lib/utils';
import { formatZagrebClock } from '@/lib/zagreb-time';

const BADGE = {
    shown: 'border-green-600/30 bg-green-600/10 text-green-700 dark:text-green-400',
    typed: 'border-amber-600/40 bg-amber-600/10 text-amber-700 dark:text-amber-400',
    tba: 'border-blue-600/30 bg-blue-600/10 text-blue-700 dark:text-blue-400',
    off: 'border-border bg-muted text-muted-foreground',
};

/** What visitors see for the row, plus a short reason when it is not obvious. */
function publicState(item: AdminTimetableItem): { label: string; className: string; note?: string } {
    if (item.outcome === 'shown') {
        return item.presenter === 'no-record'
            ? { label: 'Shown', className: BADGE.typed, note: `No speaker record, so "${item.speakerName}" shows exactly as typed.` }
            : { label: 'Shown', className: BADGE.shown };
    }
    if (item.outcome === 'tba') {
        return {
            label: 'Shown as TBA',
            className: BADGE.tba,
            note: item.isPublishable ? 'The speaker is not live, so the slot says "To be announced".' : 'Switched off, so the slot says "To be announced".',
        };
    }
    return { label: 'Not shown', className: BADGE.off };
}

type Props = {
    data: TimetableAdminData;
    /** Speaker names for the presenter dropdown. */
    speakers: { name: string; status: string }[];
    /** Resolves to an error message, or null when the change was saved. */
    onUpdate: (id: string, patch: TimetablePatch) => Promise<string | null>;
    /** Renames the columns. Resolves to an error message, or null when saved. */
    onUpdateStages: (names: StageNames) => Promise<string | null>;
    onRefresh: () => Promise<void>;
};

export function TimetableTable({ data, speakers, onUpdate, onUpdateStages, onRefresh }: Props) {
    const [busyId, setBusyId] = useState<string | null>(null);
    const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
    const [editing, setEditing] = useState<AdminTimetableItem | null>(null);

    const change = async (id: string, patch: TimetablePatch) => {
        setBusyId(id);
        setRowError(null);
        const message = await onUpdate(id, patch);
        if (message) setRowError({ id, message });
        setBusyId(null);
        return message;
    };

    const publish = (item: AdminTimetableItem, checked: boolean) => {
        // Turning on an item whose presenter has no speaker record puts the typed name on the public page at once.
        if (checked && item.presenter === 'no-record') {
            const ok = window.confirm(
                `"${item.speakerName}" has no speaker record, so publishing shows that name${item.title ? ` and "${item.title}"` : ''} on /agenda right away. Continue?`
            );
            if (!ok) return;
        }
        void change(item.id, { isPublishable: checked });
    };

    const overlapCount = data.items.filter((item) => item.overlaps.length > 0).length;

    return (
        <div>
            <div className='mb-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground'>
                <p>
                    {data.items.length} items. Changes show on /agenda straight away. Times are Croatian time.
                </p>
                <Button variant='outline' size='sm' onClick={() => void onRefresh()}>
                    Refresh
                </Button>
            </div>

            <StageNamesForm names={data.stageNames} onSave={onUpdateStages} />

            {data.invalid.length > 0 && (
                <div role='alert' className='mb-3 rounded-xl border border-destructive/40 p-4 text-sm'>
                    <p className='font-semibold text-destructive'>
                        {data.invalid.length} malformed {data.invalid.length === 1 ? 'document is' : 'documents are'} ignored by the site
                    </p>
                    <ul className='mt-1 list-disc pl-5 text-muted-foreground'>
                        {data.invalid.map((entry) => (
                            <li key={entry.id}>
                                <span className='font-mono'>{entry.id}</span>: {entry.problems.join('; ')}
                            </li>
                        ))}
                    </ul>
                    <p className='mt-1 text-muted-foreground'>Fix them in the Firebase console, Firestore, timetable.</p>
                </div>
            )}

            {overlapCount > 0 && (
                <p className='mb-3 rounded-xl border border-amber-600/40 bg-amber-600/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300'>
                    {overlapCount} {overlapCount === 1 ? 'item overlaps' : 'items overlap'} another one in the same column. They are
                    marked below; overlapping items are drawn on top of each other on /agenda.
                </p>
            )}

            <div className='overflow-x-auto rounded-2xl border'>
                <table className='w-full min-w-[720px] text-left text-sm'>
                    <thead className='border-b bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground'>
                        <tr>
                            <th scope='col' className='px-4 py-3'>Time</th>
                            <th scope='col' className='px-4 py-3'>Item</th>
                            <th scope='col' className='px-4 py-3'>On /agenda</th>
                            <th scope='col' className='px-4 py-3'>Published</th>
                            <th scope='col' className='px-4 py-3'>
                                <span className='sr-only'>Edit</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.items.map((item) => {
                            const busy = busyId === item.id;
                            const state = publicState(item);
                            const label = item.title || item.speakerName || item.id;

                            return (
                                <tr key={item.id} className='border-b align-top last:border-0'>
                                    <td className='whitespace-nowrap px-4 py-3 tabular-nums'>
                                        {formatZagrebClock(item.startTime)}–{formatZagrebClock(item.endTime)}
                                        {item.overlaps.length > 0 && (
                                            <div className='mt-1 text-xs font-medium text-amber-700 dark:text-amber-400'>Overlaps</div>
                                        )}
                                    </td>
                                    <td className='px-4 py-3'>
                                        <div className='font-semibold'>{label}</div>
                                        <div className='text-xs text-muted-foreground'>
                                            {item.track === 'all' ? 'All tracks' : data.stageNames[item.track]}
                                            {item.title && item.speakerName ? ` · ${item.speakerName}` : ''}
                                        </div>
                                        {rowError?.id === item.id && (
                                            <p role='alert' className='mt-1 max-w-xs text-xs text-destructive'>
                                                {rowError.message}
                                            </p>
                                        )}
                                    </td>
                                    <td className='px-4 py-3'>
                                        <Badge className={cn('whitespace-nowrap', state.className)}>{state.label}</Badge>
                                        {state.note && <p className='mt-1 max-w-[16rem] text-xs text-muted-foreground'>{state.note}</p>}
                                    </td>
                                    <td className='px-4 py-3'>
                                        <Switch
                                            aria-label={`Published: ${label}`}
                                            checked={item.isPublishable}
                                            disabled={busy}
                                            onCheckedChange={(checked) => publish(item, checked)}
                                        />
                                    </td>
                                    <td className='px-4 py-3 text-right'>
                                        <Button variant='outline' size='sm' disabled={busy} onClick={() => setEditing(item)}>
                                            Edit
                                        </Button>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>

            <TimetableItemDialog item={editing} stageNames={data.stageNames} speakers={speakers} onClose={() => setEditing(null)} onSave={change} />
        </div>
    );
}
