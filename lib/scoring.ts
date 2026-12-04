import { unstable_cache } from 'next/cache';

import { getDb, isFirestoreConfigured } from '@/lib/firebase-admin';
import { SCORES } from '@/lib/project-store';
import { getPublicProjects, type PublicProject } from '@/lib/projects';
import { parseScores, rankProjects, type ScoreRecord } from '@/lib/scoring-calc';

/**
 * The judges' scores and the public leaderboard.
 *
 * Judges are the organizers (the ADMIN_EMAILS allowlist), who score the approved projects in /admin/scoring; one
 * document per judge and project in `projectScores`. Scores are private: the only public output is the leaderboard
 * below, which holds a project's rank and its average score and never a judge or a single judge's score.
 *
 * Embargo: the leaderboard stays hidden until an organizer switches it on (`settings/scoring.leaderboardVisible`, off
 * by default). While it is off the scores are not even read. It ranks only projects that are public right now, and
 * with Firestore not configured or failing it shows nothing (fail closed). Cached under `LEADERBOARD_CACHE_TAG`, so
 * whatever changes a score, a switch or which projects are public must call `updateTag(LEADERBOARD_CACHE_TAG)`.
 */

export const LEADERBOARD_CACHE_TAG = 'leaderboard';
const CACHE_SECONDS = 60;

export type ScoringSettings = {
    /** Judges can score (and change their scores). Closed by default. */
    open: boolean;
    /** The leaderboard page shows the ranking. Hidden by default. */
    leaderboardVisible: boolean;
};

export const DEFAULT_SCORING_SETTINGS: ScoringSettings = { open: false, leaderboardVisible: false };

export function parseScoringSettings(data: Record<string, unknown> | undefined): ScoringSettings {
    return { open: data?.open === true, leaderboardVisible: data?.leaderboardVisible === true };
}

/** Every stored score. A document that does not parse is skipped (and logged), never counted. */
export async function readScoreRecords(): Promise<ScoreRecord[]> {
    const snapshot = await getDb().collection(SCORES).get();
    const records: ScoreRecord[] = [];
    for (const doc of snapshot.docs) {
        const data = doc.data();
        const scores = parseScores(data.scores);
        if (!scores || typeof data.projectId !== 'string' || typeof data.judge !== 'string') {
            console.error(`Firestore projectScores/${doc.id} ignored: not a valid score.`);
            continue;
        }
        records.push({ projectId: data.projectId, judge: data.judge, scores, updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : 0 });
    }
    return records;
}

export type LeaderboardEntry = Pick<PublicProject, 'id' | 'title' | 'builderName' | 'deployUrl' | 'screenshotUrl'> & { rank: number; score: number };
export type Leaderboard = { visible: boolean; entries: LeaderboardEntry[] };

/** Pure core of getLeaderboard(), exported for tests: which fields reach the page, in rank order. */
export function buildLeaderboard(projects: PublicProject[], records: ScoreRecord[]): LeaderboardEntry[] {
    // Fields are copied one by one: the judges (and anything else on a ranked project) can never reach a page.
    return rankProjects(projects, records).map(({ id, title, builderName, deployUrl, screenshotUrl, rank, score }) => ({ id, title, builderName, deployUrl, screenshotUrl, rank, score }));
}

const loadFromFirestore = unstable_cache(
    async (): Promise<Leaderboard> => {
        const settings = parseScoringSettings((await getDb().collection('settings').doc('scoring').get()).data());
        if (!settings.leaderboardVisible) return { visible: false, entries: [] };
        const [projects, records] = await Promise.all([getPublicProjects(), readScoreRecords()]);
        return { visible: true, entries: buildLeaderboard(projects, records) };
    },
    ['leaderboard-from-firestore'],
    { tags: [LEADERBOARD_CACHE_TAG], revalidate: CACHE_SECONDS }
);

/** What the public leaderboard page may show right now. Hidden (and empty) unless an organizer switched it on. */
export async function getLeaderboard(): Promise<Leaderboard> {
    if (!isFirestoreConfigured()) return { visible: false, entries: [] };
    try {
        return await loadFromFirestore();
    } catch (error) {
        console.error('Firestore leaderboard read failed; showing no leaderboard:', error);
        return { visible: false, entries: [] };
    }
}
