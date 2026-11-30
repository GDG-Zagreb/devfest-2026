// Client-safe (no data imports): the submit form, the admin and the server actions share these limits.

export const PROJECT_LIMITS = {
    builderName: 80,
    title: 100,
    description: 500,
    email: 254,
    url: 300,
} as const;

/** The most projects the site accepts, so a flood cannot fill Firestore. Raise it here if the event outgrows it. */
export const MAX_PROJECTS = 200;

/** The browser shrinks a screenshot to about this before sending; the server refuses anything bigger than the cap. */
export const SCREENSHOT_MAX_SIDE = 1280;
export const SCREENSHOT_TARGET_BYTES = 380_000;
export const MAX_SCREENSHOT_BYTES = 450_000;

/** Contact emails are kept for scoring only, and deleted this many days after the event. */
export const CONTACT_RETENTION_DAYS = 30;

/** Screenshots live in Firestore and are served by /api/project-screenshots/{id}?v={timestamp}. */
export const SCREENSHOT_URL_PREFIX = '/api/project-screenshots/';
