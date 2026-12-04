import { describe, expect, it } from 'vitest';

import { parseScores, rankProjects, weightedTotal, type ScoreRecord, type Scores } from '@/lib/scoring-calc';
import { CRITERIA } from '@/lib/scoring-constants';

const all = (n: number): Scores => ({ idea: n, technical: n, google: n, polish: n, demo: n });
const record = (projectId: string, judge: string, scores: Scores, updatedAt = 1): ScoreRecord => ({ projectId, judge, scores, updatedAt });
const project = (id: string, title = id) => ({ id, title });

describe('the rubric', () => {
    it('has five criteria with unique keys and positive weights', () => {
        expect(CRITERIA).toHaveLength(5);
        expect(new Set(CRITERIA.map((c) => c.key)).size).toBe(5);
        for (const c of CRITERIA) expect(c.weight).toBeGreaterThan(0);
    });
});

describe('parseScores', () => {
    it('accepts a whole number from 1 to 5 for every criterion', () => {
        expect(parseScores(all(3))).toEqual(all(3));
        expect(parseScores({ ...all(1), demo: 5 })).toEqual({ ...all(1), demo: 5 });
    });

    it('refuses anything missing, out of range, fractional or not a number', () => {
        for (const bad of [{ ...all(3), demo: 0 }, { ...all(3), demo: 6 }, { ...all(3), demo: 2.5 }, { ...all(3), demo: '4' }, { ...all(3), demo: NaN }, { ...all(3), demo: null }, { idea: 3 }, {}, null, 'x', [], undefined]) {
            expect(parseScores(bad), JSON.stringify(bad)).toBeNull();
        }
    });

    it('drops keys that are not criteria, so nothing extra is ever stored', () => {
        expect(parseScores({ ...all(3), bonus: 5 })).toEqual(all(3));
    });
});

describe('weightedTotal', () => {
    it('is the average of the criteria (they are weighted equally)', () => {
        expect(weightedTotal(all(4))).toBe(4);
        expect(weightedTotal({ idea: 5, technical: 5, google: 5, polish: 1, demo: 1 })).toBe(3.4);
    });
});

describe('rankProjects', () => {
    it('ranks by the average over the judges, best first, with two decimals', () => {
        const ranked = rankProjects(
            [project('a'), project('b'), project('c')],
            [record('a', 'j1', all(3)), record('b', 'j1', all(5)), record('b', 'j2', all(4)), record('c', 'j1', all(4))]
        );
        expect(ranked.map((r) => [r.id, r.rank, r.score])).toEqual([['b', 1, 4.5], ['c', 2, 4], ['a', 3, 3]]);
    });

    it('averages the exact totals, not rounded ones', () => {
        // j1: 4.2, j2: 3.4, j3: 4.2 -> 3.9333... -> 3.93
        const ranked = rankProjects([project('a')], [
            record('a', 'j1', { idea: 5, technical: 4, google: 4, polish: 4, demo: 4 }),
            record('a', 'j2', { idea: 3, technical: 3, google: 4, polish: 3, demo: 4 }),
            record('a', 'j3', { idea: 4, technical: 4, google: 4, polish: 4, demo: 5 }),
        ]);
        expect(ranked[0].score).toBe(3.93);
    });

    it('gives projects with the same score the same rank, and the next rank skips (1, 1, 3)', () => {
        const ranked = rankProjects([project('a', 'Alpha'), project('b', 'Beta'), project('c', 'Gamma')], [record('a', 'j', all(5)), record('b', 'j', all(5)), record('c', 'j', all(2))]);
        expect(ranked.map((r) => [r.id, r.rank])).toEqual([['a', 1], ['b', 1], ['c', 3]]);
    });

    it('breaks a tie in the order by title, so the list never jumps around', () => {
        const ranked = rankProjects([project('b', 'Beta'), project('a', 'Alpha')], [record('a', 'j', all(4)), record('b', 'j', all(4))]);
        expect(ranked.map((r) => r.id)).toEqual(['a', 'b']);
    });

    it('leaves out projects nobody has scored yet', () => {
        expect(rankProjects([project('a'), project('b')], [record('a', 'j', all(3))]).map((r) => r.id)).toEqual(['a']);
        expect(rankProjects([project('a')], [])).toEqual([]);
    });

    it('ignores scores for a project that is not in the list (deleted or hidden again)', () => {
        expect(rankProjects([project('a')], [record('gone', 'j', all(5)), record('a', 'j', all(1))]).map((r) => [r.id, r.score])).toEqual([['a', 1]]);
    });

    it('counts a judge once per project, with the latest score', () => {
        const ranked = rankProjects([project('a')], [record('a', 'j1', all(1), 10), record('a', 'j1', all(5), 20), record('a', 'j2', all(3), 5)]);
        expect(ranked[0].score).toBe(4);
        expect(ranked[0].judges).toEqual([{ judge: 'j1', total: 5 }, { judge: 'j2', total: 3 }]);
    });

    it('keeps the per-judge totals for the organizers, sorted by judge', () => {
        const [first] = rankProjects([project('a')], [record('a', 'zed@x.com', all(2)), record('a', 'amy@x.com', all(4))]);
        expect(first.judges.map((j) => j.judge)).toEqual(['amy@x.com', 'zed@x.com']);
    });

    it('does not change the projects it is given (extra fields are kept)', () => {
        const input = [{ id: 'a', title: 'A', builderName: 'Ada' }];
        const [out] = rankProjects(input, [record('a', 'j', all(4))]);
        expect(out).toMatchObject({ id: 'a', builderName: 'Ada', rank: 1, score: 4 });
        expect(input[0]).toEqual({ id: 'a', title: 'A', builderName: 'Ada' });
    });
});
