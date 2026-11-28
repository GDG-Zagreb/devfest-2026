'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Image from 'next/image';
import { ImagePlus, Loader2 } from 'lucide-react';

import type { AdminSpeaker, SpeakerInput } from '@/app/admin/actions';
import { preparePhoto, type PreparedPhoto } from '@/components/admin/resize-photo';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SPEAKER_TYPES } from '@/lib/speaker-constants';
import { cn } from '@/lib/utils';

export type SpeakerFormTarget = { mode: 'create' } | { mode: 'edit'; speaker: AdminSpeaker };

type Props = {
    /** What the dialog is for, or null when closed. */
    target: SpeakerFormTarget | null;
    onClose: () => void;
    /** Resolves to an error message, or null when saved. */
    onSave: (id: string | null, input: SpeakerInput) => Promise<string | null>;
    /** Loads the stored photo of a speaker as a data URL (works for hidden speakers), or null when there is none. */
    onLoadPhoto: (id: string) => Promise<string | null>;
};

// Shown under the bio and description: how the site formats them (components/rich-text.tsx).
const FORMAT_HINT = 'Blank line = new paragraph. “- ” starts a bullet. **bold**, *italic*, [label](https://link).';

const controlClass =
    'block w-full rounded-lg border border-input bg-background px-3 text-sm shadow-xs transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground';
const inputClass = cn(controlClass, 'h-10');
const textareaClass = cn(controlClass, 'min-h-24 resize-y py-2.5 leading-relaxed');

export function SpeakerFormDialog({ target, onClose, onSave, onLoadPhoto }: Props) {
    return (
        <Dialog open={target !== null} onOpenChange={(open) => !open && onClose()}>
            <DialogContent className='flex max-w-3xl flex-col overflow-hidden p-0'>
                {target && (
                    <SpeakerForm
                        key={target.mode === 'edit' ? target.speaker.id : 'new'}
                        target={target}
                        onClose={onClose}
                        onSave={onSave}
                        onLoadPhoto={onLoadPhoto}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function Field({
    label,
    hint,
    counter,
    children,
}: {
    label: string;
    hint?: string;
    counter?: string;
    children: ReactNode;
}) {
    return (
        <label className='block'>
            <span className='mb-1.5 block text-sm font-medium'>{label}</span>
            {children}
            {(hint || counter) && (
                <span className='mt-1.5 flex justify-between gap-4 text-xs text-muted-foreground'>
                    <span>{hint}</span>
                    <span className='tabular-nums'>{counter}</span>
                </span>
            )}
        </label>
    );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className='space-y-4'>
            <h3 className='text-xs font-semibold uppercase tracking-widest text-muted-foreground'>{title}</h3>
            {children}
        </section>
    );
}

function SpeakerForm({ target, onClose, onSave, onLoadPhoto }: Omit<Props, 'target'> & { target: SpeakerFormTarget }) {
    const editing = target.mode === 'edit' ? target.speaker : null;
    const [values, setValues] = useState({
        speakerName: editing?.speakerName ?? '',
        type: (SPEAKER_TYPES as readonly string[]).includes(editing?.type ?? '') ? (editing?.type as string) : 'Talk',
        speakerInfo: editing?.speakerInfo ?? '',
        company: editing?.company ?? '',
        name: editing?.title ?? '',
        info: editing?.info ?? '',
        bio: editing?.bio ?? '',
    });
    const [photo, setPhoto] = useState<PreparedPhoto | null>(null);
    const [storedPhoto, setStoredPhoto] = useState<string | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [preparing, setPreparing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const fileInput = useRef<HTMLInputElement>(null);

    // Show the speaker's current photo. Uploaded ones come from Firestore (so hidden speakers work too);
    // older ones are plain files in /public.
    useEffect(() => {
        if (!editing) return;
        if (!editing.imgSrc.startsWith('/api/speaker-photos/')) {
            setStoredPhoto(editing.imgSrc || null);
            return;
        }
        let cancelled = false;
        void onLoadPhoto(editing.id).then((url) => {
            if (!cancelled) setStoredPhoto(url);
        });
        return () => {
            cancelled = true;
        };
    }, [editing, onLoadPhoto]);

    const set = (key: keyof typeof values) => (event: { target: { value: string } }) =>
        setValues((current) => ({ ...current, [key]: event.target.value }));

    const choosePhoto = async (file: File | undefined) => {
        if (!file) return;
        setPhotoError(null);
        setPreparing(true);
        try {
            setPhoto(await preparePhoto(file));
        } catch (cause) {
            setPhotoError(cause instanceof Error ? cause.message : 'That image could not be used.');
        } finally {
            setPreparing(false);
            if (fileInput.current) fileInput.current.value = '';
        }
    };

    const save = async () => {
        if (!editing && !photo) {
            setError('Add a photo before saving.');
            return;
        }
        setSaving(true);
        setError(null);
        const message = await onSave(editing?.id ?? null, { ...values, photo: photo?.base64 });
        setSaving(false);
        if (message) setError(message);
        else onClose();
    };

    const preview = photo?.dataUrl ?? storedPhoto;

    return (
        <form
            className='flex min-h-0 flex-1 flex-col'
            onSubmit={(event) => {
                event.preventDefault();
                void save();
            }}
        >
            <header className='border-b px-6 py-5 pr-14'>
                <DialogTitle className='text-xl'>{editing ? `Edit ${editing.speakerName}` : 'Add speaker'}</DialogTitle>
                <DialogDescription className='mt-1'>
                    {editing
                        ? 'Changes show on the site straight away.'
                        : 'New speakers start hidden. Publish them from the table when you are ready.'}
                </DialogDescription>
            </header>

            <div className='min-h-0 flex-1 overflow-y-auto px-6 py-6'>
                <div className='grid gap-8 md:grid-cols-[13rem_1fr]'>
                    <Section title='Photo'>
                        <div className='mx-auto w-full max-w-[13rem] space-y-3'>
                            <div className='relative aspect-square overflow-hidden rounded-xl border bg-muted'>
                                {preview ? (
                                    <Image src={preview} alt='' fill unoptimized sizes='208px' className='object-cover object-top' />
                                ) : (
                                    <div className='flex h-full flex-col items-center justify-center gap-2 text-muted-foreground'>
                                        <ImagePlus className='h-8 w-8' aria-hidden />
                                        <span className='text-xs'>No photo yet</span>
                                    </div>
                                )}
                                {preparing && (
                                    <div className='absolute inset-0 flex items-center justify-center bg-background/70'>
                                        <Loader2 className='h-6 w-6 animate-spin' aria-hidden />
                                    </div>
                                )}
                            </div>

                            <input
                                ref={fileInput}
                                type='file'
                                accept='image/jpeg,image/png,image/webp'
                                className='sr-only'
                                aria-label='Choose a photo'
                                onChange={(event) => void choosePhoto(event.target.files?.[0])}
                            />
                            <Button
                                type='button'
                                variant='outline'
                                size='sm'
                                className='w-full'
                                disabled={preparing}
                                onClick={() => fileInput.current?.click()}
                            >
                                {preview ? 'Replace photo' : 'Upload photo'}
                            </Button>

                            {photoError ? (
                                <p role='alert' className='text-xs text-destructive'>
                                    {photoError}
                                </p>
                            ) : (
                                <p className='text-xs text-muted-foreground'>
                                    {photo
                                        ? `Ready to save (${Math.round(photo.bytes / 1000)} KB).`
                                        : 'JPEG, PNG or WebP. Large photos are shrunk automatically. Faces near the top crop best.'}
                                </p>
                            )}
                        </div>
                    </Section>

                    <div className='space-y-8'>
                        <Section title='About the speaker'>
                            <Field label='Name' hint={editing ? 'Fixed, because sessions refer to it.' : undefined}>
                                <input
                                    className={inputClass}
                                    value={values.speakerName}
                                    onChange={set('speakerName')}
                                    disabled={editing !== null}
                                    placeholder='Jane Doe'
                                    required
                                />
                            </Field>
                            <div className='grid gap-4 sm:grid-cols-2'>
                                <Field label='Role line' hint='Shown under their name.'>
                                    <input
                                        className={inputClass}
                                        value={values.speakerInfo}
                                        onChange={set('speakerInfo')}
                                        placeholder='Senior Engineer, Acme'
                                        required
                                    />
                                </Field>
                                <Field label='Company' hint='Optional. Used by the API.'>
                                    <input className={inputClass} value={values.company} onChange={set('company')} placeholder='Acme' />
                                </Field>
                            </div>
                            <Field label='Bio' counter={`${values.bio.length}/1200`} hint={`Optional. ${FORMAT_HINT}`}>
                                <textarea className={textareaClass} rows={3} value={values.bio} onChange={set('bio')} />
                            </Field>
                        </Section>

                        <Section title='Session'>
                            <div className='grid gap-4 sm:grid-cols-[9rem_1fr]'>
                                <Field label='Type'>
                                    <select className={inputClass} value={values.type} onChange={set('type')}>
                                        {SPEAKER_TYPES.map((type) => (
                                            <option key={type}>{type}</option>
                                        ))}
                                    </select>
                                </Field>
                                <Field label='Title' counter={`${values.name.length}/200`}>
                                    <textarea
                                        className={cn(textareaClass, 'min-h-0')}
                                        rows={2}
                                        value={values.name}
                                        onChange={set('name')}
                                        placeholder='What the session is called'
                                        required
                                    />
                                </Field>
                            </div>
                            <Field label='Description' counter={`${values.info.length}/1500`} hint={FORMAT_HINT}>
                                <textarea className={textareaClass} rows={4} value={values.info} onChange={set('info')} required />
                            </Field>
                        </Section>
                    </div>
                </div>
            </div>

            <footer className='flex flex-wrap items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4'>
                {error && (
                    <p role='alert' className='mr-auto text-sm text-destructive'>
                        {error}
                    </p>
                )}
                <Button type='button' variant='outline' onClick={onClose}>
                    Cancel
                </Button>
                <Button type='submit' disabled={saving || preparing}>
                    {saving ? 'Saving…' : editing ? 'Save changes' : 'Add speaker'}
                </Button>
            </footer>
        </form>
    );
}
