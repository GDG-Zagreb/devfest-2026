'use client';

import { useState } from 'react';

import type { AdminSpeaker, SpeakerPatch } from '@/app/admin/actions';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { isoToZagrebLocal, zagrebLocalToIso } from '@/lib/zagreb-time';

type Props = {
    /** The speaker being scheduled, or null when the dialog is closed. */
    speaker: AdminSpeaker | null;
    onClose: () => void;
    /** Resolves to an error message, or null when saved. */
    onSave: (id: string, patch: SpeakerPatch) => Promise<string | null>;
};

const inputClass =
    'mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring';

export function ScheduleDialog({ speaker, onClose, onSave }: Props) {
    return (
        <Dialog open={speaker !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className='p-6'>
                {/* Keyed so the fields reset for each speaker. */}
                {speaker && <ScheduleForm key={speaker.id} speaker={speaker} onClose={onClose} onSave={onSave} />}
            </DialogContent>
        </Dialog>
    );
}

function ScheduleForm({ speaker, onClose, onSave }: Omit<Props, 'speaker'> & { speaker: AdminSpeaker }) {
    const [publishAt, setPublishAt] = useState(isoToZagrebLocal(speaker.publishAt));
    const [unpublishAt, setUnpublishAt] = useState(isoToZagrebLocal(speaker.unpublishAt));
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const save = async () => {
        const start = publishAt ? zagrebLocalToIso(publishAt) : null;
        const end = unpublishAt ? zagrebLocalToIso(unpublishAt) : null;
        if ((publishAt && !start) || (unpublishAt && !end)) {
            setError('Enter a valid date and time.');
            return;
        }

        const patch: SpeakerPatch = { publishAt: start, unpublishAt: end };
        // Scheduling a reveal only makes sense for a published speaker; the start time then keeps them hidden.
        if (start && !speaker.isPublishable) patch.isPublishable = true;

        setSaving(true);
        const message = await onSave(speaker.id, patch);
        setSaving(false);
        if (message) setError(message);
        else onClose();
    };

    return (
        <div className='space-y-4'>
            <div>
                <DialogTitle className='pr-8 text-lg'>Schedule {speaker.speakerName}</DialogTitle>
                <DialogDescription className='mt-1'>
                    Times are Croatian time (Europe/Zagreb). Leave a field empty for no limit. The site checks every
                    minute or so, so a reveal can lag by up to a minute.
                </DialogDescription>
            </div>

            <label className='block text-sm font-medium'>
                Show from
                <input
                    type='datetime-local'
                    className={inputClass}
                    value={publishAt}
                    onChange={(event) => setPublishAt(event.target.value)}
                />
            </label>

            <label className='block text-sm font-medium'>
                Hide again from
                <input
                    type='datetime-local'
                    className={inputClass}
                    value={unpublishAt}
                    onChange={(event) => setUnpublishAt(event.target.value)}
                />
            </label>

            {!speaker.isPublishable && (
                <p className='text-xs text-muted-foreground'>
                    Saving a start time also switches Published on. The speaker stays hidden until that time.
                </p>
            )}

            {error && (
                <p role='alert' className='text-sm text-destructive'>
                    {error}
                </p>
            )}

            <div className='flex justify-between gap-2'>
                <Button
                    variant='ghost'
                    onClick={() => {
                        setPublishAt('');
                        setUnpublishAt('');
                    }}
                >
                    Clear both
                </Button>
                <div className='flex gap-2'>
                    <Button variant='outline' onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={() => void save()} disabled={saving}>
                        {saving ? 'Saving…' : 'Save'}
                    </Button>
                </div>
            </div>
        </div>
    );
}
