'use client';

import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';

import {
    clearScore,
    getScoringData,
    saveScore,
    setScoringSettings,
    type ScoringData,
    type ScoringProject,
    type ScoringSettingsPatch,
} from '@/app/admin/scoring-actions';
import { useAdmin } from '@/components/admin/admin-shell';
import { scoreClearedNotice, scoreSavedNotice, scoringSettingsNotice } from '@/components/admin/change-messages';
import { RefreshButton } from '@/components/admin/refresh-button';
import { ScoreDialog } from '@/components/admin/score-dialog';
import { Button } from '@/components/ui/button';
import { useConfirm } from '@/components/ui/confirm-dialog';
import { Switch } from '@/components/ui/switch';
import type { Scores } from '@/lib/scoring-calc';
import { CRITERIA, SCORE_MAX } from '@/lib/scoring-constants';

const hostOf = (url: string) => {
    try {
        return new URL(url).hostname;
    } catch {
        return url;
    }
};

/** The /admin/scoring page body: the judges score the approved projects, and organizers run the two switches. */
export function ScoringPanel() {
    const { getToken, notify } = useAdmin();
    const [data, setData] = useState<ScoringData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [scoring, setScoring] = useState<ScoringProject | null>(null);
    const { confirm, confirmDialog } = useConfirm();

    const load = useCallback(async (): Promise<boolean> => {
        const token = await getToken();
        if (!token) return false;
        const result = await getScoringData(token);
        if (result.ok) {
            setData(result.data);
            setError(null);
        } else {
            setError(result.error);
        }
        return result.ok;
    }, [getToken]);

    useEffect(() => {
        void load();
    }, [load]);

    /** Runs a server action with a fresh token; resolves to its new data, or an error message. */
    const call = async (run: (token: string) => Promise<{ ok: true; data: ScoringData } | { ok: false; error: string }>): Promise<{ data: ScoringData } | { error: string }> => {
        const token = await getToken();
        if (!token) return { error: 'Not signed in.' };
        const result = await run(token);
        return result.ok ? { data: result.data } : { error: result.error };
    };

    const save = async (id: string, scores: Scores): Promise<string | null> => {
        const result = await call((token) => saveScore(token, id, scores));
        if ('error' in result) return result.error;
        setData(result.data);
        const project = result.data.projects.find((entry) => entry.id === id);
        if (project) notify(scoreSavedNotice(project.title, project.mineTotal ?? 0));
        return null;
    };

    const clear = async (id: string): Promise<string | null> => {
        const title = data?.projects.find((entry) => entry.id === id)?.title ?? 'the project';
        const result = await call((token) => clearScore(token, id));
        if ('error' in result) return result.error;
        setData(result.data);
        notify(scoreClearedNotice(title));
        return null;
    };

    const change = async (patch: ScoringSettingsPatch) => {
        // Showing the leaderboard is public at once, so it is asked about first.
        if (patch.leaderboardVisible === true) {
            const ok = await confirm({
                title: 'Show the leaderboard to everyone?',
                description: 'The ranking and each project’s average score appear on /leaderboard straight away. Individual judges’ scores are never shown there.',
                confirmLabel: 'Show leaderboard',
            });
            if (!ok) return;
        }
        const before = data?.settings;
        const result = await call((token) => setScoringSettings(token, patch));
        if ('error' in result) {
            setError(result.error);
            return;
        }
        setData(result.data);
        setError(null);
        notify(scoringSettingsNotice(before, result.data.settings));
    };

    if (!data) {
        return error ? (
            <div role='alert' className='flex flex-wrap items-center gap-3 text-sm text-destructive'>
                <p>{error}</p>
                <Button variant='outline' size='sm' onClick={() => void load()}>
                    Try again
                </Button>
            </div>
        ) : (
            <p className='text-muted-foreground'>Loading…</p>
        );
    }

    const scoredByMe = data.projects.filter((project) => project.mine).length;

    return (
        <div>
            <div className='mb-4 space-y-4 rounded-2xl border p-4'>
                <div className='flex flex-wrap items-center justify-between gap-3'>
                    <p className='text-sm text-muted-foreground'>
                        Signed in as <span className='font-medium text-foreground'>{data.me}</span>. Judges are the organizers; you see only your own scores while you score.
                    </p>
                    <RefreshButton onRefresh={load} />
                </div>
                <div className='flex items-center gap-3'>
                    <Switch aria-label='Scoring is open' checked={data.settings.open} onCheckedChange={(checked) => void change({ open: checked })} />
                    <div>
                        <p className='text-sm font-semibold'>{data.settings.open ? 'Scoring is open' : 'Scoring is closed'}</p>
                        <p className='text-xs text-muted-foreground'>While it is open, judges can score projects and change their scores. Close it when the judging is done.</p>
                    </div>
                </div>
                <div className='flex items-center gap-3'>
                    <Switch aria-label='Leaderboard is public' checked={data.settings.leaderboardVisible} onCheckedChange={(checked) => void change({ leaderboardVisible: checked })} />
                    <div>
                        <p className='text-sm font-semibold'>{data.settings.leaderboardVisible ? 'The leaderboard is public' : 'The leaderboard is hidden'}</p>
                        <p className='text-xs text-muted-foreground'>
                            Shows the ranking and each project’s average on /leaderboard. Keep it hidden until you want to reveal it.
                        </p>
                    </div>
                </div>
            </div>

            {error && (
                <p role='alert' className='mb-3 text-sm text-destructive'>
                    {error}
                </p>
            )}

            <p className='mb-3 text-sm text-muted-foreground'>
                You scored {scoredByMe} of {data.projects.length} approved {data.projects.length === 1 ? 'project' : 'projects'}. Only approved projects can be scored.
            </p>

            <div className='overflow-x-auto rounded-2xl border'>
                <table className='w-full min-w-[640px] text-left text-sm'>
                    <thead className='border-b bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground'>
                        <tr>
                            <th scope='col' className='px-4 py-3'>Project</th>
                            <th scope='col' className='px-4 py-3'>Links</th>
                            <th scope='col' className='px-4 py-3'>Judges</th>
                            <th scope='col' className='px-4 py-3'>My score</th>
                            <th scope='col' className='px-4 py-3'>
                                <span className='sr-only'>Score</span>
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {data.projects.map((project) => (
                            <tr key={project.id} className='border-b align-top last:border-0'>
                                <td className='px-4 py-3'>
                                    <div className='font-semibold'>{project.title}</div>
                                    <div className='text-xs text-muted-foreground'>{project.builderName}</div>
                                </td>
                                <td className='px-4 py-3 text-xs'>
                                    <a className='inline-flex items-center gap-1 font-medium underline underline-offset-2' href={project.deployUrl} target='_blank' rel='noopener noreferrer nofollow'>
                                        {hostOf(project.deployUrl)}
                                        <ExternalLink className='h-3 w-3' aria-hidden />
                                    </a>
                                    <br />
                                    <a className='inline-flex items-center gap-1 text-muted-foreground underline underline-offset-2' href={project.githubUrl} target='_blank' rel='noopener noreferrer nofollow'>
                                        {project.githubUrl.replace('https://github.com/', '')}
                                        <ExternalLink className='h-3 w-3' aria-hidden />
                                    </a>
                                </td>
                                <td className='px-4 py-3 tabular-nums'>{project.judgeCount}</td>
                                <td className='px-4 py-3 tabular-nums'>
                                    {project.mineTotal === null ? <span className='text-muted-foreground'>Not scored</span> : <span className='font-semibold'>{project.mineTotal.toFixed(2)}</span>}
                                </td>
                                <td className='whitespace-nowrap px-4 py-3 text-right'>
                                    <Button variant={project.mine ? 'outline' : 'default'} size='sm' onClick={() => setScoring(project)}>
                                        {project.mine ? 'Edit score' : 'Score'}
                                    </Button>
                                </td>
                            </tr>
                        ))}
                        {data.projects.length === 0 && (
                            <tr>
                                <td colSpan={5} className='px-4 py-8 text-center text-muted-foreground'>
                                    No approved projects yet. Approve submissions in the Projects tab first.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Closed by default, so the other judges' scores do not sway a judge who has not scored yet. */}
            <details className='mt-6 rounded-2xl border p-4'>
                <summary className='cursor-pointer text-sm font-semibold'>Results, with every judge’s total (organizers only)</summary>
                {data.results.length === 0 ? (
                    <p className='mt-3 text-sm text-muted-foreground'>Nothing has been scored yet.</p>
                ) : (
                    <div className='mt-3 overflow-x-auto'>
                        <table className='w-full min-w-[560px] text-left text-sm'>
                            <thead className='text-xs uppercase tracking-wider text-muted-foreground'>
                                <tr>
                                    <th scope='col' className='py-2 pr-4'>Rank</th>
                                    <th scope='col' className='py-2 pr-4'>Project</th>
                                    <th scope='col' className='py-2 pr-4'>Average (of {SCORE_MAX})</th>
                                    <th scope='col' className='py-2'>Judges</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.results.map((result) => (
                                    <tr key={result.id} className='border-t align-top'>
                                        <td className='py-2 pr-4 tabular-nums'>{result.rank}</td>
                                        <td className='py-2 pr-4 font-semibold'>{result.title}</td>
                                        <td className='py-2 pr-4 font-semibold tabular-nums'>{result.score.toFixed(2)}</td>
                                        <td className='py-2 text-xs text-muted-foreground'>
                                            {result.judges.map((judge) => (
                                                <div key={judge.judge}>
                                                    {judge.judge}: <span className='tabular-nums'>{judge.total.toFixed(2)}</span>
                                                </div>
                                            ))}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
                <p className='mt-3 text-xs text-muted-foreground'>
                    Criteria, all weighted equally: {CRITERIA.map((criterion) => criterion.label).join(', ')}. Change them in <code>lib/scoring-constants.ts</code>.
                </p>
            </details>

            {confirmDialog}
            <ScoreDialog project={scoring ? (data.projects.find((entry) => entry.id === scoring.id) ?? scoring) : null} scoringOpen={data.settings.open} onClose={() => setScoring(null)} onSave={save} onClear={clear} />
        </div>
    );
}
