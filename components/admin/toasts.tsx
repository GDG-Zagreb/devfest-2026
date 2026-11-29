'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';

import type { Notice } from '@/components/admin/change-messages';
import { cn } from '@/lib/utils';

type Toast = Notice & { id: number };

const MAX_VISIBLE = 4;
/** Warnings stay longer: they say something the organizer may want to act on. */
const LIFETIME_MS = { success: 4500, warning: 9000 };

/** The notifications of the admin. `notify` shows one; each goes away by itself or when dismissed. */
export function useToasts() {
    const [toasts, setToasts] = useState<Toast[]>([]);
    const nextId = useRef(0);
    const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

    const dismiss = useCallback((id: number) => {
        clearTimeout(timers.current.get(id));
        timers.current.delete(id);
        setToasts((current) => current.filter((toast) => toast.id !== id));
    }, []);

    const notify = useCallback(
        (notice: Notice) => {
            const id = ++nextId.current;
            setToasts((current) => [...current.slice(-(MAX_VISIBLE - 1)), { ...notice, id }]);
            timers.current.set(id, setTimeout(() => dismiss(id), LIFETIME_MS[notice.tone]));
        },
        [dismiss]
    );

    useEffect(() => {
        const active = timers.current;
        return () => active.forEach((timer) => clearTimeout(timer));
    }, []);

    return { toasts, notify, dismiss };
}

export function ToastRegion({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
    return (
        <div
            role='status'
            aria-live='polite'
            className='pointer-events-none fixed inset-x-4 bottom-4 z-[100] flex flex-col items-end gap-2 sm:left-auto sm:right-4 sm:w-96'
        >
            {toasts.map((toast) => (
                <div
                    key={toast.id}
                    className={cn(
                        'pointer-events-auto flex w-full items-start gap-3 rounded-xl border bg-background p-4 text-sm shadow-lg',
                        toast.tone === 'warning' ? 'border-amber-600/50' : 'border-green-600/40'
                    )}
                >
                    {toast.tone === 'warning' ? (
                        <AlertTriangle className='mt-0.5 h-4 w-4 shrink-0 text-amber-600' aria-hidden />
                    ) : (
                        <CheckCircle2 className='mt-0.5 h-4 w-4 shrink-0 text-green-600' aria-hidden />
                    )}
                    <p className='flex-1'>{toast.text}</p>
                    <button
                        type='button'
                        aria-label='Dismiss'
                        className='rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring'
                        onClick={() => onDismiss(toast.id)}
                    >
                        <X className='h-4 w-4' aria-hidden />
                    </button>
                </div>
            ))}
        </div>
    );
}
