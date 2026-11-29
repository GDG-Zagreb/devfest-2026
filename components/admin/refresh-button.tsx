'use client';

import { useState } from 'react';
import { Check, Loader2, RefreshCw } from 'lucide-react';

import { Button } from '@/components/ui/button';

type State = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; at: string } | { kind: 'failed' };

const clock = new Intl.DateTimeFormat('hr-HR', { timeZone: 'Europe/Zagreb', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/**
 * Reloads the admin data and says so: the button is disabled with a spinner while it loads, then "Updated 10:32:05"
 * (Croatian time, like everything in the admin) stays next to it so you can tell how fresh the list is. If the reload
 * fails the shell shows the error and this says "Refresh failed". `onRefresh` resolves to whether the reload worked.
 */
export function RefreshButton({ onRefresh }: { onRefresh: () => Promise<boolean> }) {
    const [state, setState] = useState<State>({ kind: 'idle' });

    const run = async () => {
        setState({ kind: 'busy' });
        const ok = await onRefresh();
        setState(ok ? { kind: 'done', at: clock.format(new Date()) } : { kind: 'failed' });
    };

    return (
        <div className='flex items-center gap-2'>
            <span role='status' aria-live='polite' className='text-xs'>
                {state.kind === 'done' && (
                    <span className='inline-flex items-center gap-1'>
                        <Check className='h-3.5 w-3.5 text-green-600' aria-hidden />
                        Updated {state.at}
                    </span>
                )}
                {state.kind === 'failed' && <span className='text-destructive'>Refresh failed</span>}
            </span>
            <Button variant='outline' size='sm' disabled={state.kind === 'busy'} onClick={() => void run()}>
                {state.kind === 'busy' ? <Loader2 className='mr-1.5 h-4 w-4 animate-spin' aria-hidden /> : <RefreshCw className='mr-1.5 h-4 w-4' aria-hidden />}
                {state.kind === 'busy' ? 'Refreshing…' : 'Refresh'}
            </Button>
        </div>
    );
}
