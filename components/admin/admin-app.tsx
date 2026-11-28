'use client';

import { useCallback, useEffect, useState } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';

import {
    getSpeakerPhoto,
    listSpeakers,
    saveSpeaker,
    updateSpeaker,
    type AdminSpeaker,
    type SpeakerInput,
    type SpeakerPatch,
} from '@/app/admin/actions';
import { SpeakersTable } from '@/components/admin/speakers-table';
import { Button } from '@/components/ui/button';
import { getFirebaseAuth } from '@/lib/firebase-client';

type Session = { state: 'loading' } | { state: 'signed-out' } | { state: 'signed-in'; user: User };

/** Sign-in gate plus the speaker list. The server re-checks the allowlist on every call. */
export function AdminApp() {
    const [session, setSession] = useState<Session>({ state: 'loading' });
    const [speakers, setSpeakers] = useState<AdminSpeaker[] | null>(null);
    const [denied, setDenied] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        return onAuthStateChanged(getFirebaseAuth(), (user) => {
            setSpeakers(null);
            setDenied(null);
            setError(null);
            setSession(user ? { state: 'signed-in', user } : { state: 'signed-out' });
        });
    }, []);

    const user = session.state === 'signed-in' ? session.user : null;

    const load = useCallback(async () => {
        if (!user) return;
        setError(null);
        const result = await listSpeakers(await user.getIdToken());
        if (result.ok) {
            setSpeakers(result.data);
        } else if (result.error.includes('not allowed')) {
            setDenied(result.error);
        } else {
            setError(result.error);
        }
    }, [user]);

    useEffect(() => {
        void load();
    }, [load]);

    const signIn = async () => {
        setError(null);
        try {
            await signInWithPopup(getFirebaseAuth(), new GoogleAuthProvider());
        } catch (cause) {
            const code = (cause as { code?: string }).code;
            if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
            setError(
                code === 'auth/unauthorized-domain'
                    ? 'This site address is not authorized for sign-in. Add it under Firebase Authentication, Settings, Authorized domains.'
                    : 'Sign-in failed. Try again.'
            );
        }
    };

    // Returns an error message, or null on success, so rows can show it inline.
    const update = async (id: string, patch: SpeakerPatch): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await updateSpeaker(await user.getIdToken(), id, patch);
        if (!result.ok) return result.error;
        setSpeakers((current) => current?.map((speaker) => (speaker.id === id ? result.data : speaker)) ?? current);
        return null;
    };

    // Creates (id null) or edits a speaker's text fields. Returns an error message, or null on success.
    const save = async (id: string | null, input: SpeakerInput): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await saveSpeaker(await user.getIdToken(), id, input);
        if (!result.ok) return result.error;
        setSpeakers((current) => {
            if (!current) return current;
            return id === null
                ? [...current, result.data]
                : current.map((speaker) => (speaker.id === id ? result.data : speaker));
        });
        return null;
    };

    // The stored photo of a speaker as a data URL, for the edit form preview. Null when there is none.
    const loadPhoto = useCallback(
        async (id: string): Promise<string | null> => {
            if (!user) return null;
            const result = await getSpeakerPhoto(await user.getIdToken(), id);
            return result.ok && result.data ? `data:${result.data.contentType};base64,${result.data.base64}` : null;
        },
        [user]
    );

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto max-w-5xl'>
                <div className='flex flex-wrap items-center justify-between gap-4'>
                    <div>
                        <h1 className='text-3xl font-bold'>Speakers admin</h1>
                        <p className='mt-1 text-sm text-muted-foreground'>
                            Publish, schedule and feature speakers without a deploy.
                        </p>
                    </div>
                    {user && (
                        <div className='flex items-center gap-3 text-sm'>
                            <span className='text-muted-foreground'>{user.email}</span>
                            <Button variant='outline' size='sm' onClick={() => signOut(getFirebaseAuth())}>
                                Sign out
                            </Button>
                        </div>
                    )}
                </div>

                <div className='mt-8'>
                    {session.state === 'loading' && <p className='text-muted-foreground'>Loading…</p>}

                    {session.state === 'signed-out' && (
                        <div className='rounded-2xl border p-8 text-center'>
                            <p className='mb-4 text-muted-foreground'>Sign in with an organizer Google account.</p>
                            <Button onClick={signIn}>Sign in with Google</Button>
                        </div>
                    )}

                    {denied && (
                        <div role='alert' className='rounded-2xl border border-destructive/40 p-8 text-center'>
                            <p className='font-semibold'>{denied}</p>
                            <p className='mt-1 text-sm text-muted-foreground'>Signed in as {user?.email}.</p>
                        </div>
                    )}

                    {user && !denied && speakers === null && !error && (
                        <p className='text-muted-foreground'>Loading speakers…</p>
                    )}

                    {speakers && !denied && <SpeakersTable speakers={speakers} onUpdate={update} onSave={save} onLoadPhoto={loadPhoto} onRefresh={load} />}
                </div>

                {error && (
                    <p role='alert' className='mt-4 text-sm text-destructive'>
                        {error}
                    </p>
                )}
            </div>
        </section>
    );
}
