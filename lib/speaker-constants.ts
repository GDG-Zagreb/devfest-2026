// Kept free of data imports so client components can use it without pulling speaker data
// (including embargoed speakers) into the browser bundle.

/**
 * Max speakers in the landing page "Featured speakers" section. THE one place to change it (3 or 6 both lay out
 * cleanly, other numbers work too): the /admin limit and its messages, the landing page and the placeholders
 * all follow this value.
 */
export const MAX_FEATURED = 6;

/** Uploaded photos live in Firestore and are served by /api/speaker-photos/{id}?v={timestamp}. */
export const UPLOADED_PHOTO_PREFIX = '/api/speaker-photos/';

/** Uploaded photos are already resized in the browser and carry a query string, so next/image must not optimize them. */
export const isUploadedPhoto = (src: string) => src.startsWith(UPLOADED_PHOTO_PREFIX);

/** What a speaker's session is. Shown as the pill in the speaker dialog; chosen in /admin. */
export const SPEAKER_TYPES = ['Talk', 'Workshop', 'Pitch'] as const;
export type SpeakerType = (typeof SPEAKER_TYPES)[number];
