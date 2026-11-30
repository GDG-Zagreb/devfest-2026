import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * The private edit link of a project carries a random token. Only its SHA-256 hash is stored, so a copy of the
 * database cannot be turned into working edit links. The token is 256 random bits, so the hash is looked up
 * directly (guessing is hopeless).
 */
export const newEditToken = () => randomBytes(32).toString('base64url');
export const hashEditToken = (token: string) => createHash('sha256').update(token).digest('hex');
export const isEditToken = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);

/** Compares two secrets without leaking, through timing, how much of them matched. */
export function secretsMatch(a: string, b: string): boolean {
    const digest = (value: string) => createHash('sha256').update(value).digest();
    return timingSafeEqual(digest(a), digest(b));
}
