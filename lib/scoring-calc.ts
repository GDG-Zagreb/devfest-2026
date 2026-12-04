import { CRITERIA, SCORE_MAX, SCORE_MIN, type CriterionKey } from '@/lib/scoring-constants';

/**
 * The arithmetic of the scoring, pure and client-safe (the score form shows a live total with it, the server ranks with
 * it). A judge's score for a project is the weighted average of the criteria (from SCORE_MIN to SCORE_MAX); a project's
 * score is the average over the judges who scored it, rounded to two decimals; projects are ranked by it, and projects
 * with the same score share a rank (1, 1, 3).
 */

export type Scores = Record<CriterionKey, number>;

/** One judge's scores for one project, as stored. */
export type ScoreRecord = { projectId: string; judge: string; scores: Scores; updatedAt: number };

/** The scores if there is a whole number in range for every criterion (and nothing else counts), else null. */
export function parseScores(value: unknown): Scores | null {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    const raw = value as Record<string, unknown>;
    const scores = {} as Scores;
    for (const { key } of CRITERIA) {
        const score = raw[key];
        if (typeof score !== 'number' || !Number.isInteger(score) || score < SCORE_MIN || score > SCORE_MAX) return null;
        scores[key] = score;
    }
    return scores;
}

const TOTAL_WEIGHT = CRITERIA.reduce((sum, { weight }) => sum + weight, 0);

/** One judge's score for a project: the weighted average of the criteria. */
export function weightedTotal(scores: Scores): number {
    return CRITERIA.reduce((sum, { key, weight }) => sum + scores[key] * weight, 0) / TOTAL_WEIGHT;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export type Ranked<T> = T & {
    rank: number;
    /** The average over the judges who scored it, to two decimals. */
    score: number;
    /** What each judge gave in total. Organizers only: never put this on a public page. */
    judges: { judge: string; total: number }[];
};

/**
 * The projects that have at least one score, best first. Records for a project that is not in `projects` (deleted, or
 * hidden again) are ignored, and so is an older record by the same judge for the same project (the latest wins).
 */
export function rankProjects<T extends { id: string; title: string }>(projects: T[], records: ScoreRecord[]): Ranked<T>[] {
    const latest = new Map<string, ScoreRecord>();
    for (const record of records) {
        const key = `${record.projectId}\n${record.judge}`;
        const current = latest.get(key);
        if (!current || record.updatedAt >= current.updatedAt) latest.set(key, record);
    }
    const byProject = new Map<string, ScoreRecord[]>();
    latest.forEach((record) => byProject.set(record.projectId, [...(byProject.get(record.projectId) ?? []), record]));

    const scored: { project: T; score: number; judges: { judge: string; total: number }[] }[] = [];
    for (const project of projects) {
        const given = byProject.get(project.id);
        if (!given || given.length === 0) continue;
        // The average of the exact totals, rounded once at the end (not an average of rounded numbers).
        const average = given.reduce((sum, record) => sum + weightedTotal(record.scores), 0) / given.length;
        const judges = given.map((record) => ({ judge: record.judge, total: round2(weightedTotal(record.scores)) })).sort((a, b) => a.judge.localeCompare(b.judge));
        scored.push({ project, score: round2(average), judges });
    }

    scored.sort((a, b) => b.score - a.score || a.project.title.localeCompare(b.project.title) || a.project.id.localeCompare(b.project.id));

    const ranked: Ranked<T>[] = [];
    scored.forEach((entry, index) => {
        // Equal scores share the rank of the first of them: 1, 1, 3.
        const rank = index > 0 && scored[index - 1].score === entry.score ? ranked[index - 1].rank : index + 1;
        ranked.push({ ...entry.project, score: entry.score, judges: entry.judges, rank });
    });
    return ranked;
}
