'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { DEFAULT_STAGE_NAMES, MAX_STAGE_NAME, STAGE_TRACKS, type StageNames } from '@/lib/timetable-constants';

type Props = {
    names: StageNames;
    /** Resolves to an error message, or null when saved. */
    onSave: (names: StageNames) => Promise<string | null>;
};

const inputClass =
    'block h-10 w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30';

const LABEL: Record<(typeof STAGE_TRACKS)[number], string> = {
    talks: 'First column',
    workshops: 'Second column',
    builders: 'Third column',
};

/** The three column headings of /agenda. */
export function StageNamesForm({ names, onSave }: Props) {
    const [values, setValues] = useState<StageNames>(names);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

    // Re-sync when the server sends different names (refresh, or saved elsewhere).
    const [seen, setSeen] = useState(names);
    if (JSON.stringify(seen) !== JSON.stringify(names)) {
        setSeen(names);
        setValues(names);
    }

    const dirty = STAGE_TRACKS.some((track) => values[track].trim() !== names[track]);

    const save = async () => {
        setSaving(true);
        setMessage(null);
        const error = await onSave(values);
        setSaving(false);
        setMessage(error ? { kind: 'error', text: error } : { kind: 'ok', text: 'Saved.' });
    };

    return (
        <form
            className='mb-4 rounded-2xl border p-4'
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
        >
            <h3 className='text-sm font-semibold'>Stage names</h3>
            <p className='mt-0.5 text-xs text-muted-foreground'>The column headings on /agenda.</p>

            <div className='mt-3 grid gap-3 sm:grid-cols-3'>
                {STAGE_TRACKS.map((track) => (
                    <label key={track} className='block text-xs font-medium text-muted-foreground'>
                        {LABEL[track]}
                        <input
                            className={`${inputClass} mt-1 text-foreground`}
                            value={values[track]}
                            maxLength={MAX_STAGE_NAME}
                            placeholder={DEFAULT_STAGE_NAMES[track]}
                            onChange={(event) => setValues((current) => ({ ...current, [track]: event.target.value }))}
                            required
                        />
                    </label>
                ))}
            </div>

            <div className='mt-3 flex flex-wrap items-center gap-3'>
                <Button type='submit' size='sm' disabled={saving || !dirty}>
                    {saving ? 'Saving…' : 'Save names'}
                </Button>
                {message && (
                    <p role={message.kind === 'error' ? 'alert' : 'status'} className={message.kind === 'error' ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                        {message.text}
                    </p>
                )}
            </div>
        </form>
    );
}
