import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, fakeFirebaseAdmin, resetDb } from './helpers/admin-mocks';
import { projectDoc } from './helpers/project-fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { buildLeaderboard, getLeaderboard, parseScoringSettings, readScoreRecords } from '@/lib/scoring';
import type { PublicProject } from '@/lib/projects';
import type { Scores } from '@/lib/scoring-calc';

const A = 'prj-00000000000a';
const B = 'prj-00000000000b';
const HIDDEN = 'prj-00000000000c';
const all = (n: number): Scores => ({ idea: n, technical: n, google: n, polish: n, demo: n });
const score = (projectId: string, judge: string, n: number) => ({ projectId, judge, scores: all(n), updatedAt: 1 });

function seed() {
    db.seed('projects', {
        [A]: projectDoc({ title: 'Alpha', createdAt: 100, screenshotId: 'scr-00000000000a' }),
        [B]: projectDoc({ title: 'Beta', createdAt: 200, deployKey: 'b', deployUrl: 'https://b.dev/x', screenshotId: 'scr-00000000000b' }),
        [HIDDEN]: projectDoc({ title: 'In review', createdAt: 300, isPublishable: false, deployKey: 'c', deployUrl: 'https://c.dev/x', screenshotId: 'scr-00000000000c' }),
    });
    db.seed('projectScores', {
        'a1': score(A, 'judge-one@example.com', 5),
        'a2': score(A, 'judge-two@example.com', 3),
        'b1': score(B, 'judge-one@example.com', 5),
        'b2': score(B, 'judge-two@example.com', 5),
        'h1': score(HIDDEN, 'judge-one@example.com', 5),
    });
}

beforeEach(() => {
    resetDb();
    vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '/key.json');
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('the public leaderboard', () => {
    it('is hidden until an organizer switches it on, even when scores exist, and the scores are not even read', async () => {
        seed();
        const spy = vi.spyOn(db, 'collection');
        expect(await getLeaderboard()).toEqual({ visible: false, entries: [] });
        expect(spy.mock.calls.map(([name]) => name)).not.toContain('projectScores');
    });

    it('ranks the approved projects by their average when switched on', async () => {
        seed();
        db.seed('settings', { scoring: { leaderboardVisible: true } });
        const board = await getLeaderboard();
        expect(board.visible).toBe(true);
        expect(board.entries.map((e) => [e.rank, e.title, e.score])).toEqual([[1, 'Beta', 5], [2, 'Alpha', 4]]);
    });

    it('leaves out a project that is not public, even if it was scored', async () => {
        seed();
        db.seed('settings', { scoring: { leaderboardVisible: true } });
        expect((await getLeaderboard()).entries.map((e) => e.title)).not.toContain('In review');
    });

    it('never carries a judge, an email or a single judge’s score', async () => {
        seed();
        db.seed('settings', { scoring: { leaderboardVisible: true } });
        const board = await getLeaderboard();
        for (const entry of board.entries) expect(Object.keys(entry).sort()).toEqual(['builderName', 'deployUrl', 'id', 'rank', 'score', 'screenshotUrl', 'title']);
        expect(JSON.stringify(board)).not.toMatch(/judge|@example|scores|editTokenHash|email/i);
    });

    it('shows a switched-on leaderboard with no entries until something is scored', async () => {
        db.seed('projects', { [A]: projectDoc({ title: 'Alpha', screenshotId: 'scr-00000000000a' }) });
        db.seed('settings', { scoring: { leaderboardVisible: true } });
        expect(await getLeaderboard()).toEqual({ visible: true, entries: [] });
    });

    it('shows nothing when Firestore fails or is not configured (fail closed)', async () => {
        seed();
        db.seed('settings', { scoring: { leaderboardVisible: true } });
        vi.spyOn(db, 'collection').mockImplementation(() => {
            throw new Error('UNAVAILABLE');
        });
        expect(await getLeaderboard()).toEqual({ visible: false, entries: [] });

        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        expect(await getLeaderboard()).toEqual({ visible: false, entries: [] });
    });
});

describe('buildLeaderboard', () => {
    const pub = (id: string, title: string): PublicProject => ({ id, title, builderName: 'X', description: 'long text', githubUrl: 'https://github.com/a/b', deployUrl: 'https://a.dev/', screenshotUrl: '/api/project-screenshots/scr-000000000001?v=1' });

    it('copies only what the page shows (no description, no GitHub link)', () => {
        const [entry] = buildLeaderboard([pub(A, 'Alpha')], [score(A, 'j', 4)]);
        expect(entry).toEqual({ id: A, title: 'Alpha', builderName: 'X', deployUrl: 'https://a.dev/', screenshotUrl: '/api/project-screenshots/scr-000000000001?v=1', rank: 1, score: 4 });
    });
});

describe('reading scores and settings', () => {
    it('skips a document that is not a valid score instead of counting it', async () => {
        db.seed('projectScores', {
            good: score(A, 'j', 3),
            bad1: { projectId: A, judge: 'j', scores: { ...all(3), demo: 9 }, updatedAt: 1 },
            bad2: { projectId: A, scores: all(3) },
            bad3: { judge: 'j', scores: all(3) },
        });
        expect((await readScoreRecords()).map((r) => r.scores.idea)).toEqual([3]);
    });

    it('treats anything but a real true as off', () => {
        expect(parseScoringSettings(undefined)).toEqual({ open: false, leaderboardVisible: false });
        expect(parseScoringSettings({ open: 'true', leaderboardVisible: 1 })).toEqual({ open: false, leaderboardVisible: false });
        expect(parseScoringSettings({ open: true, leaderboardVisible: true })).toEqual({ open: true, leaderboardVisible: true });
    });
});
