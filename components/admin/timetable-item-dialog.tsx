'use client';

import { useState } from 'react';

import type { AdminTimetableItem, NewTimetableItem, TimetablePatch } from '@/app/admin/timetable-actions';
import type { ItemKind, Track } from '@/lib/timetable';
import { CONFERENCE_DATE, STAGE_TRACKS, type StageNames } from '@/lib/timetable-constants';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { isoToZagrebLocal, zagrebLocalToIso } from '@/lib/zagreb-time';

/** What the dialog is for: a new item, an existing one, or closed (null). */
export type ItemDialogTarget = { mode: 'create' } | { mode: 'edit'; item: AdminTimetableItem } | null;

type Props = {
    target: ItemDialogTarget;
    stageNames: StageNames;
    /** Speakers to pick the presenter from, so names cannot be mistyped. */
    speakers: { name: string; status: string }[];
    onClose: () => void;
    /** Resolves to an error message, or null when saved. */
    onSave: (id: string, patch: TimetablePatch) => Promise<string | null>;
    /** Resolves to an error message, or null when created. */
    onCreate: (input: NewTimetableItem) => Promise<string | null>;
};

const KIND_LABELS: Record<ItemKind, string> = { session: 'Session (talk or workshop)', break: 'Break', general: 'General (opening, setup…)' };

const controlClass =
    'block w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30';
const inputClass = cn(controlClass, 'h-10');
const textareaClass = cn(controlClass, 'resize-y py-2.5 leading-relaxed');

export function TimetableItemDialog({ target, ...rest }: Props) {
    return (
        <Dialog open={target !== null} onOpenChange={(open) => !open && rest.onClose()}>
            <DialogContent className='max-h-[90vh] max-w-xl overflow-y-auto p-6'>
                {/* Keyed so the fields reset for each item (and for a new one). */}
                {target && <ItemForm key={target.mode === 'edit' ? target.item.id : 'new'} item={target.mode === 'edit' ? target.item : null} {...rest} />}
            </DialogContent>
        </Dialog>
    );
}

const OTHER = '__other__';

function ItemForm({ item, stageNames, speakers, onClose, onSave, onCreate }: Omit<Props, 'target'> & { item: AdminTimetableItem | null }) {
    // The conference is one day, so only the clock time is editable; the date stays as it is.
    const startLocal = item ? isoToZagrebLocal(item.startTime) : `${CONFERENCE_DATE}T10:00`;
    const endLocal = item ? isoToZagrebLocal(item.endTime) : `${CONFERENCE_DATE}T10:30`;
    const [kind, setKind] = useState<ItemKind>('session');
    const [start, setStart] = useState(startLocal.slice(11));
    const [end, setEnd] = useState(endLocal.slice(11));
    const [title, setTitle] = useState(item?.title ?? '');
    const [description, setDescription] = useState(item?.description ?? '');
    const [track, setTrack] = useState<Track>(item?.track ?? 'talks');
    const [speakerName, setSpeakerName] = useState(item?.speakerName ?? '');
    // A presenter with no speaker record (e.g. only a first name) is edited as free text.
    const knownPresenter = speakers.some((speaker) => speaker.name.toLowerCase() === speakerName.toLowerCase());
    const [custom, setCustom] = useState(Boolean(item?.speakerName) && !knownPresenter);
    const presenterSelect = custom ? OTHER : speakers.find((speaker) => speaker.name.toLowerCase() === speakerName.toLowerCase())?.name ?? '';
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const startTime = zagrebLocalToIso(`${startLocal.slice(0, 10)}T${start}`);
        const endTime = zagrebLocalToIso(`${endLocal.slice(0, 10)}T${end}`);
        if (!startTime || !endTime) {
            setError('Enter a start and an end time.');
            return;
        }

        if (!item) {
            setSaving(true);
            setError(null);
            const message = await onCreate({
                kind,
                track,
                startTime,
                endTime,
                ...(title.trim() && { title }),
                ...(description.trim() && { description }),
                ...(speakerName.trim() && { speakerName }),
            });
            setSaving(false);
            if (message) setError(message);
            else onClose();
            return;
        }

        // Only send what changed, so an untouched field is never rewritten.
        const patch: TimetablePatch = {};
        if (track !== item.track) patch.track = track;
        if (startTime !== item.startTime) patch.startTime = startTime;
        if (endTime !== item.endTime) patch.endTime = endTime;
        if (title.trim() !== (item.title ?? '')) patch.title = title;
        if (description.trim() !== (item.description ?? '')) patch.description = description;
        if (speakerName.trim() !== (item.speakerName ?? '')) patch.speakerName = speakerName;
        if (Object.keys(patch).length === 0) {
            onClose();
            return;
        }

        setSaving(true);
        setError(null);
        const message = await onSave(item.id, patch);
        setSaving(false);
        if (message) setError(message);
        else onClose();
    };

    return (
        <form
            className='space-y-5'
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
        >
            <div>
                <DialogTitle className='pr-8 text-lg'>{item ? item.title || item.speakerName || 'Edit item' : 'Add agenda item'}</DialogTitle>
                <DialogDescription className='mt-1'>
                    {item
                        ? 'Times are Croatian time. A session with a speaker takes its title from the speaker unless you set one here.'
                        : 'Times are Croatian time, on the conference day. The new item starts hidden: switch Published on in the list when it should appear on /agenda.'}
                </DialogDescription>
            </div>

            {!item && (
                <label className='block text-sm font-medium'>
                    <span className='mb-1.5 block'>Type</span>
                    <select className={inputClass} value={kind} onChange={(event) => setKind(event.target.value as ItemKind)}>
                        {(Object.keys(KIND_LABELS) as ItemKind[]).map((value) => (
                            <option key={value} value={value}>
                                {KIND_LABELS[value]}
                            </option>
                        ))}
                    </select>
                    <span className='mt-1.5 block text-xs font-normal text-muted-foreground'>
                        A session shows “To be announced” while its speaker is hidden; a break or general item is simply left out. The type cannot be changed later.
                    </span>
                </label>
            )}

            <label className='block text-sm font-medium'>
                <span className='mb-1.5 block'>Stage</span>
                <select className={inputClass} value={track} onChange={(event) => setTrack(event.target.value as Track)}>
                    {STAGE_TRACKS.map((stage) => (
                        <option key={stage} value={stage}>
                            {stageNames[stage]}
                        </option>
                    ))}
                    <option value='all'>All stages (full width)</option>
                </select>
            </label>

            <div className='grid grid-cols-2 gap-4'>
                <label className='block text-sm font-medium'>
                    <span className='mb-1.5 block'>Starts</span>
                    <input type='time' className={inputClass} value={start} onChange={(event) => setStart(event.target.value)} required />
                </label>
                <label className='block text-sm font-medium'>
                    <span className='mb-1.5 block'>Ends</span>
                    <input type='time' className={inputClass} value={end} onChange={(event) => setEnd(event.target.value)} required />
                </label>
            </div>

            <label className='block text-sm font-medium'>
                <span className='mb-1.5 block'>Title</span>
                <input
                    className={inputClass}
                    value={title}
                    maxLength={200}
                    onChange={(event) => setTitle(event.target.value)}
                    placeholder={speakerName ? 'Uses the speaker’s talk title' : 'What the item is called'}
                />
            </label>

            <label className='block text-sm font-medium'>
                <span className='mb-1.5 block'>Presenter</span>
                <select
                    className={inputClass}
                    value={presenterSelect}
                    onChange={(event) => {
                        const value = event.target.value;
                        if (value === OTHER) {
                            setCustom(true);
                        } else {
                            setCustom(false);
                            setSpeakerName(value);
                        }
                    }}
                >
                    <option value=''>No presenter</option>
                    {speakers.map((speaker) => (
                        <option key={speaker.name} value={speaker.name}>
                            {speaker.name}
                            {speaker.status === 'live' ? '' : ` (${speaker.status})`}
                        </option>
                    ))}
                    <option value={OTHER}>Someone without a speaker record…</option>
                </select>
                {custom && (
                    <input
                        className={cn(inputClass, 'mt-2')}
                        value={speakerName}
                        maxLength={80}
                        onChange={(event) => setSpeakerName(event.target.value)}
                        placeholder='Name as it should show'
                        aria-label='Presenter name'
                    />
                )}
                <span className='mt-1.5 block text-xs font-normal text-muted-foreground'>
                    {custom
                        ? 'This person has no speaker record, so the name shows exactly as typed once the item is published. Add them in the Speakers tab to link them.'
                        : 'A linked speaker’s role and talk title are used, and the item stays hidden while the speaker is hidden.'}
                </span>
            </label>

            <label className='block text-sm font-medium'>
                <span className='mb-1.5 block'>Description</span>
                <textarea
                    className={textareaClass}
                    rows={3}
                    maxLength={500}
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder='Optional'
                />
            </label>

            <div className='flex flex-wrap items-center justify-end gap-3'>
                {error && (
                    <p role='alert' className='mr-auto text-sm text-destructive'>
                        {error}
                    </p>
                )}
                <Button type='button' variant='outline' onClick={onClose}>
                    Cancel
                </Button>
                <Button type='submit' disabled={saving}>
                    {saving ? 'Saving…' : item ? 'Save changes' : 'Add item'}
                </Button>
            </div>
        </form>
    );
}
