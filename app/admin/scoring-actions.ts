'use server';

import { createHash } from 'node:crypto';

import { revalidatePath, updateTag } from 'next/cache';

import { AdminError, guardAs, type ActionResult } from '@/lib/admin-auth';
import { getDb } from '@/lib/firebase-admin';
import { isProjectId } from '@/lib/ids';
import { PROJECTS, SCORES } from '@/lib/project-store';
import { toPublicProject, type PublicProject } from '@/lib/projects';
import { LEADERBOARD_CACHE_TAG, parseScoringSettings, readScoreRecords, type ScoringSettings } from '@/lib/scoring';
import { parseScores, rankProjects, weightedTotal, type Scores } from '@/lib/scoring-calc';
import { SCORE_MAX, SCORE_MIN } from '@/lib/scoring-constants';

/**
 * Judges' actions (/admin/scoring). The judges are the organizers: every action runs through the same ID token and
 * ADMIN_EMAILS check as the rest of /admin (lib/admin-auth.ts), and a judge is identified by their verified email, never
 * by anything the browser sends. Scores are private to organizers; the public leaderboard (lib/scoring.ts) shows only a
 * project's rank and average.
 */

export type { ActionResult };

export type ScoringProject = Pick<PublicProject, 'id' | 'title' | 'builderName' | 'githubUrl' | 'deployUrl'> & {
    /** What the signed-in judge gave, or null while they have not scored it. */
    mine: Scores | null;
    /** The signed-in judge's total (1 to 5), or null. */
    mineTotal: number | null;
    /** How many judges have scored it. */
    judgeCount: number;
};

export type ScoringResult = { id: string; title: string; rank: number; score: number; judges: { judge: string; total: number }[] };

export type ScoringData = {
    settings: ScoringSettings;
    /** The signed-in judge. */
    me: string;
    /** The approved projects, in the order they were submitted. */
    projects: ScoringProject[];
    /** The ranking with every judge's total, for the organizers. */
    results: ScoringResult[];
};

export type ScoringSettingsPatch = { open?: boolean; leaderboardVisible?: boolean };

/** One document per judge and project, so a judge's second save replaces the first. */
const scoreDocId = (projectId: string, judge: string) => `${projectId}__${createHash('sha256').update(judge).digest('hex').slice(0, 16)}`;

async function readSettings(): Promise<ScoringSettings> {
    return parseScoringSettings((await getDb().collection('settings').doc('scoring').get()).data());
}

/** Reads fresh (not through the public cache): the approved projects, every score and the settings. */
async function loadData(me: string): Promise<ScoringData> {
    const db = getDb();
    const [projectDocs, records, settings] = await Promise.all([db.collection(PROJECTS).get(), readScoreRecords(), readSettings()]);

    const approved = projectDocs.docs
        .flatMap((doc) => {
            const project = toPublicProject(doc.id, doc.data());
            return project ? [{ project, createdAt: typeof doc.data().createdAt === 'number' ? (doc.data().createdAt as number) : 0 }] : [];
        })
        .sort((a, b) => a.createdAt - b.createdAt || a.project.id.localeCompare(b.project.id))
        .map((entry) => entry.project);

    const ranked = rankProjects(approved, records);
    const judgeCounts = new Map(ranked.map((entry) => [entry.id, entry.judges.length]));

    const projects = approved.map((project): ScoringProject => {
        const mine = records.filter((record) => record.projectId === project.id && record.judge === me).sort((a, b) => b.updatedAt - a.updatedAt)[0];
        return {
            id: project.id,
            title: project.title,
            builderName: project.builderName,
            githubUrl: project.githubUrl,
            deployUrl: project.deployUrl,
            mine: mine?.scores ?? null,
            mineTotal: mine ? Math.round(weightedTotal(mine.scores) * 100) / 100 : null,
            judgeCount: judgeCounts.get(project.id) ?? 0,
        };
    });

    return {
        settings,
        me,
        projects,
        results: ranked.map(({ id, title, rank, score, judges }) => ({ id, title, rank, score, judges })),
    };
}

/** What the leaderboard and the scores of the judges depend on changed. */
function expireLeaderboard() {
    updateTag(LEADERBOARD_CACHE_TAG);
    revalidatePath('/leaderboard');
}

function assertProjectId(id: unknown): asserts id is string {
    if (typeof id !== 'string' || !isProjectId(id)) throw new AdminError('Invalid project.');
}

export async function getScoringData(idToken: string): Promise<ActionResult<ScoringData>> {
    return guardAs(idToken, (me) => loadData(me));
}

/**
 * Saves the signed-in judge's scores for one approved project (a second save replaces the first). Every criterion needs a
 * whole number from SCORE_MIN to SCORE_MAX, and nothing is saved while scoring is closed.
 */
export async function saveScore(idToken: string, projectId: string, scores: Scores): Promise<ActionResult<ScoringData>> {
    return guardAs(idToken, async (me) => {
        assertProjectId(projectId);
        const clean = parseScores(scores);
        if (!clean) throw new AdminError(`Score every criterion with a whole number from ${SCORE_MIN} to ${SCORE_MAX}.`);
        if (!(await readSettings()).open) throw new AdminError('Scoring is closed.');

        const doc = await getDb().collection(PROJECTS).doc(projectId).get();
        if (!doc.exists) throw new AdminError('Project not found.');
        // Only what visitors can see is scored: a project in review, or hidden again, is not.
        if (!toPublicProject(projectId, doc.data() ?? {})) throw new AdminError('Only approved projects can be scored.');

        await getDb().collection(SCORES).doc(scoreDocId(projectId, me)).set({ projectId, judge: me, scores: clean, updatedAt: Date.now() });
        expireLeaderboard();
        return loadData(me);
    });
}

/** Takes the signed-in judge's own scores for a project back (only theirs, and only while scoring is open). */
export async function clearScore(idToken: string, projectId: string): Promise<ActionResult<ScoringData>> {
    return guardAs(idToken, async (me) => {
        assertProjectId(projectId);
        if (!(await readSettings()).open) throw new AdminError('Scoring is closed.');
        const ref = getDb().collection(SCORES).doc(scoreDocId(projectId, me));
        if (!(await ref.get()).exists) throw new AdminError('You have not scored this project.');
        await ref.delete();
        expireLeaderboard();
        return loadData(me);
    });
}

/** Opens or closes scoring, and shows or hides the public leaderboard. Both start off. */
export async function setScoringSettings(idToken: string, patch: ScoringSettingsPatch): Promise<ActionResult<ScoringData>> {
    return guardAs(idToken, async (me) => {
        if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) throw new AdminError('Invalid change.');
        const unknownKey = Object.keys(patch).find((key) => key !== 'open' && key !== 'leaderboardVisible');
        if (unknownKey) throw new AdminError(`Cannot change "${unknownKey}".`);
        const changes: Record<string, boolean> = {};
        for (const key of ['open', 'leaderboardVisible'] as const) {
            if (patch[key] === undefined) continue;
            if (typeof patch[key] !== 'boolean') throw new AdminError('Each switch must be on or off.');
            changes[key] = patch[key];
        }
        if (Object.keys(changes).length === 0) throw new AdminError('Nothing to change.');

        await getDb().collection('settings').doc('scoring').set(changes, { merge: true });
        expireLeaderboard();
        return loadData(me);
    });
}
