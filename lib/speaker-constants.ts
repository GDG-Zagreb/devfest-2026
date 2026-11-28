// Kept free of data imports so client components can use it without pulling speaker data
// (including embargoed speakers) into the browser bundle.

/** Max speakers shown in the landing page "Featured speakers" section. */
export const MAX_FEATURED = 3;

/** Uploaded photos live in Firestore and are served by /api/speaker-photos/{id}?v={timestamp}. */
export const UPLOADED_PHOTO_PREFIX = '/api/speaker-photos/';

/** Uploaded photos are already resized in the browser and carry a query string, so next/image must not optimize them. */
export const isUploadedPhoto = (src: string) => src.startsWith(UPLOADED_PHOTO_PREFIX);
