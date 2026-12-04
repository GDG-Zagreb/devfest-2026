'use client';

import { useState } from 'react';
import { CircleAlert, ExternalLink } from 'lucide-react';

import type { ScoringProject } from '@/app/admin/scoring-actions';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { weightedTotal, type Scores } from '@/lib/scoring-calc';
import { CRITERIA, SCORE_MAX, SCORE_MIN, SCORE_VALUES, type CriterionKey } from '@/lib/scoring-constants';
import { cn } from '@/lib/utils';

type Props = {
    /** The project being scored, or null when the dialog is closed. */
    project: ScoringProject | null;
    /** Scoring is open; when it is not, the scores are shown but cannot be changed. */
    scoringOpen: boolean;
    onClose: () => void;
    /** Saves the scores; resolves to an error message, or null when saved. */
    onSave: (id: string, scores: Scores) => Promise<string | null>;
    onClear: (id: string) => Promise<string | null>;
};

const linkClass = 'inline-flex items-center gap-1.5 font-semibold underline underline-offset-4 hover:no-underline';

export function ScoreDialog({ project, ...rest }: Props) {
    return (
        <Dialog open={project !== null} onOpenChange={(open) => !open && rest.onClose()}>
            <DialogContent className='max-h-[90vh] max-w-xl overflow-y-auto p-6'>
                {/* Keyed so the choices reset for each project. */}
                {project && <ScoreForm key={project.id} project={project} {...rest} />}
            </DialogContent>
        </Dialog>
    );
}

function ScoreForm({ project, scoringOpen, onClose, onSave, onClear }: Omit<Props, 'project'> & { project: ScoringProject }) {
    const [choice, setChoice] = useState<Partial<Scores>>(project.mine ?? {});
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const { confirm, confirmDialog } = useConfirm();

    const complete = CRITERIA.every(({ key }) => choice[key] !== undefined);
    const total = complete ? weightedTotal(choice as Scores) : null;

    const run = async (work: () => Promise<string | null>) => {
        setBusy(true);
        setError(null);
        const message = await work();
        setBusy(false);
        if (message) setError(message);
        else onClose();
    };

    return (
        <form
            className='space-y-5'
            noValidate
            onSubmit={(event) => {
                event.preventDefault();
                if (!complete) {
                    setError('Choose a score for every criterion.');
                    return;
                }
                void run(() => onSave(project.id, choice as Scores));
            }}
        >
            <div>
                <DialogTitle className='pr-8 text-lg'>{project.title}</DialogTitle>
                <DialogDescription className='mt-1'>
                    by {project.builderName}. Score each criterion from {SCORE_MIN} (weak) to {SCORE_MAX} (excellent).
                </DialogDescription>
            </div>

            <div className='flex flex-wrap gap-x-6 gap-y-2 text-sm'>
                <a className={linkClass} href={project.deployUrl} target='_blank' rel='noopener noreferrer nofollow'>
                    <ExternalLink className='h-4 w-4' aria-hidden />
                    Open live demo
                </a>
                <a className={linkClass} href={project.githubUrl} target='_blank' rel='noopener noreferrer nofollow'>
                    <ExternalLink className='h-4 w-4' aria-hidden />
                    Open GitHub
                </a>
            </div>

            {!scoringOpen && (
                <p role='status' className='rounded-lg border border-amber-600/50 px-3 py-2 text-sm'>
                    Scoring is closed, so scores can no longer be changed.
                </p>
            )}

            <div className='space-y-4'>
                {CRITERIA.map(({ key, label, hint }) => (
                    <fieldset key={key} disabled={!scoringOpen || busy} className='space-y-1.5'>
                        <legend className='text-sm font-semibold'>{label}</legend>
                        <p className='text-xs text-muted-foreground'>{hint}</p>
                        <div role='radiogroup' aria-label={label} className='flex gap-2'>
                            {SCORE_VALUES.map((value) => {
                                const selected = choice[key as CriterionKey] === value;
                                return (
                                    <button
                                        key={value}
                                        type='button'
                                        role='radio'
                                        aria-checked={selected}
                                        aria-label={`${label}: ${value}`}
                                        onClick={() => {
                                            setChoice((current) => ({ ...current, [key]: value }));
                                            // An earlier message (nothing chosen yet, or a refused save) no longer applies.
                                            setError(null);
                                        }}
                                        className={cn(
                                            'h-10 w-10 rounded-lg border text-sm font-semibold tabular-nums transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
                                            selected ? 'border-primary bg-primary text-primary-foreground' : 'bg-background hover:bg-muted'
                                        )}
                                    >
                                        {value}
                                    </button>
                                );
                            })}
                        </div>
                    </fieldset>
                ))}
            </div>

            <p className='text-sm' aria-live='polite'>
                {total === null ? (
                    <span className='text-muted-foreground'>Choose a score for every criterion.</span>
                ) : (
                    <>
                        Total <span className='text-lg font-bold tabular-nums'>{total.toFixed(2)}</span> out of {SCORE_MAX}
                    </>
                )}
            </p>

            {error && (
                <div role='alert' className='flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive'>
                    <CircleAlert className='mt-0.5 h-4 w-4 shrink-0' aria-hidden />
                    <span>{error}</span>
                </div>
            )}

            <div className='flex flex-wrap items-center gap-3'>
                <Button type='submit' disabled={busy || !scoringOpen}>
                    {busy ? 'Saving…' : project.mine ? 'Update my scores' : 'Save my scores'}
                </Button>
                {project.mine && scoringOpen && (
                    <Button
                        type='button'
                        variant='outline'
                        className='text-destructive hover:text-destructive'
                        disabled={busy}
                        onClick={() => {
                            void confirm({
                                title: `Take back your scores for "${project.title}"?`,
                                description: 'Your scores for this project are removed. You can score it again while scoring is open.',
                                confirmLabel: 'Take back',
                                destructive: true,
                            }).then((ok) => {
                                if (ok) void run(() => onClear(project.id));
                            });
                        }}
                    >
                        Take back my scores
                    </Button>
                )}
            </div>
            {confirmDialog}
        </form>
    );
}
