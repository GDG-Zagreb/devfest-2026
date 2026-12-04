// Client-safe (no data imports): the judges' form, the admin and the server all use the same rubric.

/**
 * The rubric the judges score every project against. THE one place to change criteria, wording or weights: the score
 * form, the totals and the leaderboard all follow this list. A criterion's weight is relative to the others (all 1 =
 * equal). Changing a `key` orphans scores already given under the old key, so rename the label, not the key.
 */
export const CRITERIA = [
    { key: 'idea', label: 'Idea', hint: 'Is it original, and does it solve a real problem?', weight: 1 },
    { key: 'technical', label: 'Technical quality', hint: 'How well is it built?', weight: 1 },
    { key: 'google', label: 'Use of Google and AI', hint: 'Does it make good use of Google products, Gemini or other AI?', weight: 1 },
    { key: 'polish', label: 'Polish and UX', hint: 'Is it clear, pleasant to use and finished?', weight: 1 },
    { key: 'demo', label: 'Demo', hint: 'Does the live demo work, and does it tell the story?', weight: 1 },
] as const;

export type CriterionKey = (typeof CRITERIA)[number]['key'];

/** Every criterion is scored with a whole number from SCORE_MIN to SCORE_MAX. */
export const SCORE_MIN = 1;
export const SCORE_MAX = 5;
export const SCORE_VALUES = Array.from({ length: SCORE_MAX - SCORE_MIN + 1 }, (_, i) => SCORE_MIN + i);
