'use client';

import { useCallback, useRef, useState, type ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';

export type ConfirmOptions = {
    title: string;
    description?: ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    /** Styles the confirm button as a destructive action (deleting, withdrawing). */
    destructive?: boolean;
};

/**
 * A confirmation dialog in place of window.confirm(), which is unstyled, blocks the page, cannot be themed and is
 * suppressed by some browsers. Use it like the browser call:
 *
 *   const { confirm, confirmDialog } = useConfirm();
 *   if (!(await confirm({ title: 'Delete it?', destructive: true }))) return;
 *   ...
 *   return (<>{...}{confirmDialog}</>);
 *
 * `confirm` resolves to true when the person confirms, and to false when they cancel, press Escape or click outside.
 * Render `confirmDialog` once in the component that calls `confirm` (inside another dialog is fine).
 */
export function useConfirm() {
    const [options, setOptions] = useState<ConfirmOptions | null>(null);
    const resolver = useRef<((confirmed: boolean) => void) | null>(null);
    const cancelRef = useRef<HTMLButtonElement>(null);

    const settle = useCallback((confirmed: boolean) => {
        resolver.current?.(confirmed);
        resolver.current = null;
        setOptions(null);
    }, []);

    const confirm = useCallback((next: ConfirmOptions) => {
        // A second question while one is open cancels the first.
        resolver.current?.(false);
        return new Promise<boolean>((resolve) => {
            resolver.current = resolve;
            setOptions(next);
        });
    }, []);

    const confirmDialog = (
        <Dialog open={options !== null} onOpenChange={(open) => !open && settle(false)}>
            <DialogContent
                className='max-w-md p-6'
                // Focus lands on Cancel, so pressing Enter by reflex never confirms something destructive.
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    cancelRef.current?.focus();
                }}
            >
                {options && (
                    <div className='space-y-5'>
                        <div className='space-y-2'>
                            <DialogTitle className='pr-8 text-lg'>{options.title}</DialogTitle>
                            {options.description && <DialogDescription className='text-sm leading-relaxed'>{options.description}</DialogDescription>}
                        </div>
                        <div className='flex flex-wrap justify-end gap-3'>
                            <Button ref={cancelRef} type='button' variant='outline' onClick={() => settle(false)}>
                                {options.cancelLabel ?? 'Cancel'}
                            </Button>
                            <Button type='button' variant={options.destructive ? 'destructive' : 'default'} onClick={() => settle(true)}>
                                {options.confirmLabel ?? 'Confirm'}
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );

    return { confirm, confirmDialog };
}
