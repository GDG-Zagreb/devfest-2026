import { revalidatePath, updateTag } from 'next/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_TOKEN, db, fakeFirebaseAdmin, resetDb, signInAsAdmin, tokens } from './helpers/admin-mocks';
import { projectDoc } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { deleteProject } from '@/app/admin/project-actions';
import { clearScore, getScoringData, saveScore, setScoringSettings, type ScoringData } from '@/app/admin/scoring-actions';
import type { Scores } from '@/lib/scoring-calc';

const A = 'prj-00000000000a';
const B = 'prj-00000000000b';
const HIDDEN = 'prj-00000000000c';
const OTHER_JUDGE = 'token-of-the-other-judge';
const all = (n: number): Scores => ({ idea: n, technical: n, google: n, polish: n, demo: n });
const ok = (result: { ok: true; data: ScoringData } | { ok: false; error: string }) => {
    if (!result.ok) throw new Error(`expected ok, got: ${result.error}`);
    return result.data;
};
const open = () => db.seed('settings', { scoring: { open: true } });
const scoreDocs = () => Array.from(db.table('projectScores').entries());

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-05T12:00:00+01:00'));
    resetDb();
    signInAsAdmin(vi.stubEnv.bind(vi));
    tokens.set(OTHER_JUDGE, { email: 'Other@Example.com', email_verified: true });
    tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    db.seed('projects', {
        [A]: projectDoc({ title: 'Alpha', createdAt: 100, screenshotId: 'scr-00000000000a' }),
        [B]: projectDoc({ title: 'Beta', createdAt: 200, deployKey: 'b.dev/x', deployUrl: 'https://b.dev/x', screenshotId: 'scr-00000000000b' }),
        [HIDDEN]: projectDoc({ title: 'In review', createdAt: 300, isPublishable: false, needsReview: true, deployKey: 'c.dev/x', deployUrl: 'https://c.dev/x', screenshotId: 'scr-00000000000c' }),
    });
});

afterEach(() => vi.useRealTimers());

describe('who may judge', () => {
    it('refuses someone who is not an organizer, and writes and reveals nothing', async () => {
        open();
        const results = await Promise.all([
            getScoringData('stranger'),
            saveScore('stranger', A, all(5)),
            clearScore('stranger', A),
            setScoringSettings('stranger', { leaderboardVisible: true }),
            getScoringData(undefined as never),
        ]);
        for (const result of results) expect(result.ok).toBe(false);
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
        expect(JSON.stringify(results)).not.toContain('Alpha');
    });
});

describe('getScoringData', () => {
    it('lists the approved projects only, in submission order, closed and hidden by default, with the judge named', async () => {
        const data = ok(await getScoringData(ADMIN_TOKEN));
        expect(data.projects.map((p) => p.title)).toEqual(['Alpha', 'Beta']);
        expect(data.settings).toEqual({ open: false, leaderboardVisible: false });
        expect(data.me).toBe('organizer@example.com');
        expect(data.projects[0]).toMatchObject({ mine: null, mineTotal: null, judgeCount: 0, deployUrl: 'https://notes.example.dev/app' });
        expect(data.results).toEqual([]);
    });

    it('shows each judge only their own scores in the project rows, and everyone in the results', async () => {
        open();
        await saveScore(ADMIN_TOKEN, A, all(5));
        await saveScore(OTHER_JUDGE, A, all(3));
        const mine = ok(await getScoringData(ADMIN_TOKEN));
        expect(mine.projects[0]).toMatchObject({ mine: all(5), mineTotal: 5, judgeCount: 2 });
        const theirs = ok(await getScoringData(OTHER_JUDGE));
        expect(theirs.projects[0]).toMatchObject({ mine: all(3), mineTotal: 3, judgeCount: 2 });
        expect(mine.results).toEqual([{ id: A, title: 'Alpha', rank: 1, score: 4, judges: [{ judge: 'organizer@example.com', total: 5 }, { judge: 'other@example.com', total: 3 }] }]);
    });
});

describe('saveScore', () => {
    it('is refused while scoring is closed, and nothing is stored', async () => {
        expect(await saveScore(ADMIN_TOKEN, A, all(4))).toEqual({ ok: false, error: 'Scoring is closed.' });
        expect(scoreDocs()).toEqual([]);
    });

    it('stores one document per judge and project, with the judge, and expires the leaderboard', async () => {
        open();
        const data = ok(await saveScore(ADMIN_TOKEN, A, all(4)));
        expect(data.projects.find((p) => p.id === A)).toMatchObject({ mine: all(4), mineTotal: 4, judgeCount: 1 });
        const [[id, stored]] = scoreDocs();
        expect(stored).toEqual({ projectId: A, judge: 'organizer@example.com', scores: all(4), updatedAt: Date.now() });
        // The document id carries no email.
        expect(id).toMatch(/^prj-00000000000a__[0-9a-f]{16}$/);
        expect(updateTag).toHaveBeenCalledWith('leaderboard');
        expect(revalidatePath).toHaveBeenCalledWith('/leaderboard');
    });

    it('replaces a judge’s earlier scores instead of adding more, and keeps the judges apart', async () => {
        open();
        await saveScore(ADMIN_TOKEN, A, all(2));
        await saveScore(ADMIN_TOKEN, A, all(5));
        expect(scoreDocs()).toHaveLength(1);
        await saveScore(OTHER_JUDGE, A, all(1));
        expect(scoreDocs()).toHaveLength(2);
        const data = ok(await getScoringData(ADMIN_TOKEN));
        expect(data.results[0].score).toBe(3);
    });

    it('lets two judges score the same project, and one judge score two', async () => {
        open();
        await saveScore(ADMIN_TOKEN, A, all(5));
        await saveScore(ADMIN_TOKEN, B, all(2));
        const data = ok(await getScoringData(ADMIN_TOKEN));
        expect(data.results.map((r) => [r.title, r.rank, r.score])).toEqual([['Alpha', 1, 5], ['Beta', 2, 2]]);
    });

    it('needs a whole number from 1 to 5 for every criterion, and stores only the criteria', async () => {
        open();
        const message = 'Score every criterion with a whole number from 1 to 5.';
        for (const bad of [{ ...all(3), demo: 0 }, { ...all(3), demo: 6 }, { ...all(3), demo: 2.5 }, { ...all(3), demo: '4' }, { idea: 3 }, {}, null, 'x']) {
            expect(await saveScore(ADMIN_TOKEN, A, bad as never), JSON.stringify(bad)).toEqual({ ok: false, error: message });
        }
        expect(scoreDocs()).toEqual([]);
        await saveScore(ADMIN_TOKEN, A, { ...all(3), bonus: 5 } as never);
        expect(scoreDocs()[0][1].scores).toEqual(all(3));
    });

    it('only scores projects that are approved', async () => {
        open();
        expect(await saveScore(ADMIN_TOKEN, HIDDEN, all(5))).toEqual({ ok: false, error: 'Only approved projects can be scored.' });
        expect(await saveScore(ADMIN_TOKEN, 'prj-0000000000ff', all(5))).toEqual({ ok: false, error: 'Project not found.' });
        for (const id of ['../x', 'speaker', '', 'prj-xyz']) expect(await saveScore(ADMIN_TOKEN, id, all(5))).toEqual({ ok: false, error: 'Invalid project.' });
        expect(scoreDocs()).toEqual([]);
    });
});

describe('clearScore', () => {
    it('removes only the signed-in judge’s own scores, and expires the leaderboard', async () => {
        open();
        await saveScore(ADMIN_TOKEN, A, all(5));
        await saveScore(OTHER_JUDGE, A, all(3));
        vi.mocked(updateTag).mockClear();
        const data = ok(await clearScore(ADMIN_TOKEN, A));
        expect(data.projects[0]).toMatchObject({ mine: null, judgeCount: 1 });
        expect(scoreDocs().map(([, d]) => d.judge)).toEqual(['other@example.com']);
        expect(updateTag).toHaveBeenCalledWith('leaderboard');
    });

    it('is refused when there is nothing to clear, when scoring is closed, and for a bad id', async () => {
        open();
        expect(await clearScore(ADMIN_TOKEN, A)).toEqual({ ok: false, error: 'You have not scored this project.' });
        expect(await clearScore(ADMIN_TOKEN, '../x')).toEqual({ ok: false, error: 'Invalid project.' });
        await saveScore(ADMIN_TOKEN, A, all(5));
        db.seed('settings', { scoring: { open: false } });
        expect(await clearScore(ADMIN_TOKEN, A)).toEqual({ ok: false, error: 'Scoring is closed.' });
        expect(scoreDocs()).toHaveLength(1);
    });
});

describe('setScoringSettings', () => {
    it('opens and closes scoring and shows or hides the leaderboard, independently, and expires the leaderboard', async () => {
        expect(ok(await setScoringSettings(ADMIN_TOKEN, { open: true })).settings).toEqual({ open: true, leaderboardVisible: false });
        expect(ok(await setScoringSettings(ADMIN_TOKEN, { leaderboardVisible: true })).settings).toEqual({ open: true, leaderboardVisible: true });
        expect(ok(await setScoringSettings(ADMIN_TOKEN, { open: false })).settings).toEqual({ open: false, leaderboardVisible: true });
        expect(updateTag).toHaveBeenCalledWith('leaderboard');
        expect(revalidatePath).toHaveBeenCalledWith('/leaderboard');
    });

    it('keeps the leaderboard hidden when only scoring is opened', async () => {
        await setScoringSettings(ADMIN_TOKEN, { open: true });
        expect(db.read('settings', 'scoring')).toEqual({ open: true });
    });

    it('refuses unknown fields, non-booleans and an empty change', async () => {
        expect(await setScoringSettings(ADMIN_TOKEN, { winner: 'x' } as never)).toEqual({ ok: false, error: 'Cannot change "winner".' });
        expect(await setScoringSettings(ADMIN_TOKEN, { open: 'yes' } as never)).toEqual({ ok: false, error: 'Each switch must be on or off.' });
        expect(await setScoringSettings(ADMIN_TOKEN, {})).toEqual({ ok: false, error: 'Nothing to change.' });
        expect(await setScoringSettings(ADMIN_TOKEN, null as never)).toEqual({ ok: false, error: 'Invalid change.' });
        expect(db.writes).toEqual([]);
    });
});

describe('deleting a project', () => {
    it('takes its scores with it, and leaves other projects’ scores', async () => {
        open();
        await saveScore(ADMIN_TOKEN, A, all(5));
        await saveScore(OTHER_JUDGE, A, all(4));
        await saveScore(ADMIN_TOKEN, B, all(2));
        expect((await deleteProject(ADMIN_TOKEN, A)).ok).toBe(true);
        expect(scoreDocs().map(([, d]) => d.projectId)).toEqual([B]);
    });
});
