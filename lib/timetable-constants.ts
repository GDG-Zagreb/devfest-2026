/**
 * Stage (column) names of the timetable. Client-safe: no data imports, so admin components can use it.
 * The names are stored in Firestore (settings/timetable) and edited in /admin; these are the defaults.
 */

export const STAGE_TRACKS = ['talks', 'workshops', 'builders'] as const;
export type StageTrack = (typeof STAGE_TRACKS)[number];
export type StageNames = Record<StageTrack, string>;

export const DEFAULT_STAGE_NAMES: StageNames = {
    talks: 'Talks',
    workshops: 'Workshops',
    builders: 'Builders / Vibers / Talkers',
};

export const MAX_STAGE_NAME = 60;

/** The one day of the conference (Zagreb time). New agenda items are created on this day. */
export const CONFERENCE_DATE = '2026-12-05';

/** The most guided starts one agenda item can have (a workshop people can join at several slots). */
export const MAX_GUIDED_STARTS = 6;
