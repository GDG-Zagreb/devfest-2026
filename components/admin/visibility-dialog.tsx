'use client';

import { useState } from 'react';

import type { AdminSpeaker, SpeakerPatch } from '@/app/admin/actions';
import { PublishStatusBadge } from '@/components/admin/publish-status-badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { MAX_FEATURED } from '@/lib/speaker-constants';
import { cn } from '@/lib/utils';
import { isoToZagrebLocal, zagrebLocalToIso } from '@/lib/zagreb-time';

type Mode = 'hidden' | 'visible' | 'scheduled';

type Props = {
    /** The speaker being edited, or null when the dialog is closed. */
    speaker: AdminSpeaker | null;
    /** True when MAX_FEATURED other speakers are already featured. */
    featureBlocked: boolean;
    onClose: () => void;
    /** Resolves to an error message, or null when saved. */
    onSave: (id: string, patch: SpeakerPatch) => Promise<string | null>;
};

const inputClass =
    'mt-2 block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30';

const OPTIONS: { mode: Mode; title: string; hint: string }[] = [
    { mode: 'hidden', title: 'Hidden', hint: 'Nowhere on the site or in the API. Use this while a speaker is under embargo.' },
    { mode: 'visible', title: 'Visible now', hint: 'Shown on the site straight away.' },
    { mode: 'scheduled', title: 'Reveal on a date', hint: 'Hidden until that time, then visible. Once revealed they stay visible.' },
];

export function VisibilityDialog({ speaker, featureBlocked, onClose, onSave }: Props) {
    return (
        <Dialog open={speaker !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className='max-w-md p-6'>
                {/* Keyed so the fields reset for each speaker. */}
                {speaker && <VisibilityForm key={speaker.id} speaker={speaker} featureBlocked={featureBlocked} onClose={onClose} onSave={onSave} />}
            </DialogContent>
        </Dialog>
    );
}

function initialMode(speaker: AdminSpeaker): Mode {
    if (!speaker.isPublishable) return 'hidden';
    if (speaker.publishAt && Date.parse(speaker.publishAt) > Date.now()) return 'scheduled';
    return 'visible';
}

function VisibilityForm({ speaker, featureBlocked, onClose, onSave }: Omit<Props, 'speaker'> & { speaker: AdminSpeaker }) {
    const [mode, setMode] = useState<Mode>(initialMode(speaker));
    const [revealAt, setRevealAt] = useState(isoToZagrebLocal(speaker.publishAt));
    const [featured, setFeatured] = useState(speaker.isFeatured);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const cannotFeature = !speaker.isFeatured && featureBlocked;

    const save = async () => {
        // Visibility is always written as a whole, so a stale reveal date or hide date can never linger.
        const patch: SpeakerPatch = { isPublishable: mode !== 'hidden', publishAt: null, unpublishAt: null };

        if (mode === 'scheduled') {
            const iso = revealAt ? zagrebLocalToIso(revealAt) : null;
            if (!iso) {
                setError('Pick the date and time to reveal.');
                return;
            }
            if (Date.parse(iso) <= Date.now()) {
                setError('That time has passed. Choose a future time, or pick "Visible now".');
                return;
            }
            patch.publishAt = iso;
        }
        if (featured !== speaker.isFeatured) patch.isFeatured = featured;

        setSaving(true);
        setError(null);
        const message = await onSave(speaker.id, patch);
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
                <DialogTitle className='pr-8 text-lg'>{speaker.speakerName}</DialogTitle>
                {/* asChild: the badge is a <div>, which cannot sit inside the default <p>. */}
                <DialogDescription asChild>
                    <div className='mt-1 flex items-center gap-2'>
                        Currently <PublishStatusBadge status={speaker.status} />
                    </div>
                </DialogDescription>
            </div>

            <fieldset className='space-y-2'>
                <legend className='sr-only'>Visibility</legend>
                {OPTIONS.map((option) => (
                    <label
                        key={option.mode}
                        className={cn(
                            'block cursor-pointer rounded-xl border p-3 transition-colors',
                            mode === option.mode ? 'border-foreground/60 bg-muted/60' : 'hover:bg-muted/40'
                        )}
                    >
                        <span className='flex items-start gap-3'>
                            <input
                                type='radio'
                                name='visibility'
                                className='mt-1 accent-foreground'
                                checked={mode === option.mode}
                                onChange={() => {
                                    setMode(option.mode);
                                    setError(null);
                                }}
                            />
                            <span className='block'>
                                <span className='block text-sm font-semibold'>{option.title}</span>
                                <span className='block text-xs text-muted-foreground'>{option.hint}</span>
                            </span>
                        </span>
                        {option.mode === 'scheduled' && mode === 'scheduled' && (
                            <span className='ml-7 block'>
                                <input
                                    type='datetime-local'
                                    className={inputClass}
                                    value={revealAt}
                                    onChange={(event) => setRevealAt(event.target.value)}
                                    aria-label='Reveal date and time'
                                />
                                <span className='mt-1 block text-xs text-muted-foreground'>
                                    Croatian time. The site checks about once a minute, so allow up to a minute.
                                </span>
                            </span>
                        )}
                    </label>
                ))}
            </fieldset>

            <div className='flex items-start justify-between gap-4 rounded-xl border p-3'>
                <div>
                    <p className='text-sm font-semibold'>Featured on the home page</p>
                    <p className='text-xs text-muted-foreground'>
                        {cannotFeature
                            ? `Already ${MAX_FEATURED} featured. Turn one off first.`
                            : mode === 'visible'
                              ? `Up to ${MAX_FEATURED} speakers are spotlighted.`
                              : `Up to ${MAX_FEATURED} speakers are spotlighted. Only counts once the speaker is visible.`}
                    </p>
                </div>
                <Switch aria-label='Featured on the home page' checked={featured} disabled={cannotFeature} onCheckedChange={setFeatured} />
            </div>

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
                    {saving ? 'Saving…' : 'Save'}
                </Button>
            </div>
        </form>
    );
}
