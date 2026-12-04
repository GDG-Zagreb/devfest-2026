'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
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
import {
    createTimetableItem,
    deleteTimetableItem,
    listTimetable,
    updateStageNames,
    updateTimetableItem,
    type NewTimetableItem,
    type TimetableAdminData,
    type TimetablePatch,
} from '@/app/admin/timetable-actions';
import { type Notice, itemChangeNotice, itemCreatedNotice, itemDeletedNotice, speakerChangeNotice, speakerSavedNotice, STAGE_NAMES_NOTICE } from '@/components/admin/change-messages';
import { ToastRegion, useToasts } from '@/components/admin/toasts';
import { Button } from '@/components/ui/button';
import { getFirebaseAuth } from '@/lib/firebase-client';
import type { StageNames } from '@/lib/timetable-constants';
import { cn } from '@/lib/utils';

type Session = { state: 'loading' } | { state: 'signed-out' } | { state: 'signed-in'; user: User };

/** What the admin pages (/admin/speakers, /admin/agenda) get from the shell. Every handler resolves to an error message or null. */
export type AdminContextValue = {
    speakers: AdminSpeaker[];
    timetable: TimetableAdminData;
    /** Reloads both lists from the server; resolves to whether it worked (the shell shows the error itself). */
    refresh: () => Promise<boolean>;
    updateSpeakerFlags: (id: string, patch: SpeakerPatch) => Promise<string | null>;
    saveSpeakerDetails: (id: string | null, input: SpeakerInput) => Promise<string | null>;
    loadPhoto: (id: string) => Promise<string | null>;
    updateItem: (id: string, patch: TimetablePatch) => Promise<string | null>;
    updateStages: (names: StageNames) => Promise<string | null>;
    createItem: (input: NewTimetableItem) => Promise<string | null>;
    deleteItem: (id: string) => Promise<string | null>;
    /** A fresh ID token for sections that load their own data (projects), or null when signed out. */
    getToken: () => Promise<string | null>;
    notify: (notice: Notice) => void;
};

const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
    const value = useContext(AdminContext);
    if (!value) throw new Error('useAdmin must be used inside <AdminShell>.');
    return value;
}

const NAV = [
    { href: '/admin/speakers', label: 'Speakers' },
    { href: '/admin/agenda', label: 'Agenda' },
    { href: '/admin/projects', label: 'Projects' },
    { href: '/admin/scoring', label: 'Scoring' },
];

/**
 * Layout of every /admin page: sign-in gate, the loaded data and the section navigation. It lives in the layout,
 * so moving between Speakers and Agenda keeps the session and the data. The server re-checks the allowlist on every call.
 */
export function AdminShell({ children }: { children: ReactNode }) {
    const pathname = usePathname();
    const [session, setSession] = useState<Session>({ state: 'loading' });
    const [speakers, setSpeakers] = useState<AdminSpeaker[] | null>(null);
    const [timetable, setTimetable] = useState<TimetableAdminData | null>(null);
    const [denied, setDenied] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const { toasts, notify, dismiss } = useToasts();

    useEffect(() => {
        return onAuthStateChanged(getFirebaseAuth(), (user) => {
            setSpeakers(null);
            setTimetable(null);
            setDenied(null);
            setError(null);
            setSession(user ? { state: 'signed-in', user } : { state: 'signed-out' });
        });
    }, []);

    const user = session.state === 'signed-in' ? session.user : null;

    const load = useCallback(async (): Promise<boolean> => {
        if (!user) return false;
        setError(null);
        try {
            const token = await user.getIdToken();
            const [speakerResult, timetableResult] = await Promise.all([listSpeakers(token), listTimetable(token)]);
            for (const result of [speakerResult, timetableResult]) {
                if (!result.ok) {
                    if (result.error.includes('not allowed')) setDenied(result.error);
                    else setError(result.error);
                    break;
                }
            }
            if (speakerResult.ok) setSpeakers(speakerResult.data);
            if (timetableResult.ok) setTimetable(timetableResult.data);
            return speakerResult.ok && timetableResult.ok;
        } catch {
            // Network drop or a failed deploy mid-request: show it instead of waiting on "Loading…" forever.
            setError('Could not reach the server. Check your connection and use Refresh or sign out and in again.');
            return false;
        }
    }, [user]);

    useEffect(() => {
        void load();
    }, [load]);

    const signIn = async () => {
        setError(null);
        try {
            const provider = new GoogleAuthProvider();
            // Always show Google's account chooser. Without it, signing out and in again silently reuses the same
            // Google account, so an organizer who tried the wrong account could never switch.
            provider.setCustomParameters({ prompt: 'select_account' });
            await signInWithPopup(getFirebaseAuth(), provider);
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

    // A speaker change (hidden, scheduled, new) changes what their timetable items show, so refresh that list too.
    const reloadTimetable = async () => {
        if (!user) return;
        const result = await listTimetable(await user.getIdToken());
        if (result.ok) setTimetable(result.data);
    };

    // Returns an error message, or null on success, so rows can show it inline.
    const update = async (id: string, patch: SpeakerPatch): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await updateSpeaker(await user.getIdToken(), id, patch);
        if (!result.ok) return result.error;
        setSpeakers((current) => current?.map((speaker) => (speaker.id === id ? result.data : speaker)) ?? current);
        notify(speakerChangeNotice(speakers?.find((speaker) => speaker.id === id), result.data));
        void reloadTimetable();
        return null;
    };

    // Changes one timetable item; the server returns the whole refreshed list (overlaps depend on the other items).
    const updateItem = async (id: string, patch: TimetablePatch): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await updateTimetableItem(await user.getIdToken(), id, patch);
        if (!result.ok) return result.error;
        setTimetable(result.data);
        const changed = result.data.items.find((item) => item.id === id);
        if (changed) notify(itemChangeNotice(timetable?.items.find((item) => item.id === id), changed));
        return null;
    };

    const createItem = async (input: NewTimetableItem): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await createTimetableItem(await user.getIdToken(), input);
        if (!result.ok) return result.error;
        setTimetable(result.data.timetable);
        const created = result.data.timetable.items.find((item) => item.id === result.data.id);
        if (created) notify(itemCreatedNotice(created));
        return null;
    };

    const deleteItem = async (id: string): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await deleteTimetableItem(await user.getIdToken(), id);
        if (!result.ok) return result.error;
        setTimetable(result.data);
        notify(itemDeletedNotice(timetable?.items.find((item) => item.id === id)));
        return null;
    };

    const updateStages = async (names: StageNames): Promise<string | null> => {
        if (!user) return 'Not signed in.';
        const result = await updateStageNames(await user.getIdToken(), names);
        if (!result.ok) return result.error;
        setTimetable(result.data);
        notify(STAGE_NAMES_NOTICE);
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
        notify(speakerSavedNotice(id === null ? undefined : speakers?.find((speaker) => speaker.id === id), result.data));
        void reloadTimetable();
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

    // Stable between renders: sections that load their own data (projects) depend on it in an effect, so a new
    // function every render would make them reload forever.
    const getToken = useCallback(async (): Promise<string | null> => (user ? user.getIdToken() : null), [user]);

    const ready = speakers && timetable && !denied;

    const value: AdminContextValue | null = ready
        ? { speakers, timetable, refresh: load, updateSpeakerFlags: update, saveSpeakerDetails: save, loadPhoto, updateItem, updateStages, createItem, deleteItem, getToken, notify }
        : null;

    return (
        <section className='container mx-auto px-4 py-16'>
            <div className='mx-auto max-w-5xl'>
                <div className='flex flex-wrap items-center justify-between gap-4'>
                    <div>
                        <h1 className='text-3xl font-bold'>Organizer admin</h1>
                        <p className='mt-1 text-sm text-muted-foreground'>Publish speakers and the agenda without a deploy.</p>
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
                            <Button variant='outline' size='sm' className='mt-4' onClick={() => signOut(getFirebaseAuth())}>
                                Sign out and use another account
                            </Button>
                        </div>
                    )}

                    {user && !denied && (speakers === null || timetable === null) && !error && (
                        <p className='text-muted-foreground'>Loading…</p>
                    )}

                    {value && (
                        <>
                            <nav aria-label='Admin sections' className='mb-4 inline-flex h-10 items-center rounded-md bg-muted p-1 text-muted-foreground'>
                                {NAV.map((item) => {
                                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                                    return (
                                        <Link
                                            key={item.href}
                                            href={item.href}
                                            aria-current={active ? 'page' : undefined}
                                            className={cn(
                                                'inline-flex items-center rounded-sm px-4 py-1.5 text-sm font-medium transition-colors hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring',
                                                active && 'bg-background text-foreground shadow-xs'
                                            )}
                                        >
                                            {item.label}
                                        </Link>
                                    );
                                })}
                            </nav>
                            <AdminContext.Provider value={value}>{children}</AdminContext.Provider>
                        </>
                    )}
                </div>

                {error && (
                    <div role='alert' className='mt-4 flex flex-wrap items-center gap-3 text-sm text-destructive'>
                        <p>{error}</p>
                        {user && (
                            <Button variant='outline' size='sm' onClick={() => void load()}>
                                Try again
                            </Button>
                        )}
                    </div>
                )}
            </div>
            <ToastRegion toasts={toasts} onDismiss={dismiss} />
        </section>
    );
}
