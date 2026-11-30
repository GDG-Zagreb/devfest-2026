import { randomBytes } from 'node:crypto';

/**
 * Public ids: opaque, never derived from a name or a time, and never edited afterwards. A session id looks like
 * "ses-3fa9c27b01de", a photo id like "img-9b1e44d0a7c2" (the prefix says what it is, the rest is 48 random bits).
 * They only use [a-z0-9-], which is what the admin and the photo route accept.
 */
const SESSION_PREFIX = 'ses-';
const PHOTO_PREFIX = 'img-';
const PROJECT_PREFIX = 'prj-';
const SCREENSHOT_PREFIX = 'scr-';

const random = () => randomBytes(6).toString('hex');

export const newSessionId = () => `${SESSION_PREFIX}${random()}`;
export const newPhotoId = () => `${PHOTO_PREFIX}${random()}`;
export const newProjectId = () => `${PROJECT_PREFIX}${random()}`;
export const newScreenshotId = () => `${SCREENSHOT_PREFIX}${random()}`;

export const isSessionId = (value: string) => /^ses-[0-9a-f]{12}$/.test(value);
export const isPhotoId = (value: string) => /^img-[0-9a-f]{12}$/.test(value);
export const isProjectId = (value: string) => /^prj-[0-9a-f]{12}$/.test(value);
export const isScreenshotId = (value: string) => /^scr-[0-9a-f]{12}$/.test(value);
