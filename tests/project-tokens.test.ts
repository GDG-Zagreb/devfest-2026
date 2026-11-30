import { describe, expect, it } from 'vitest';

import { hashEditToken, isEditToken, newEditToken, secretsMatch } from '@/lib/project-tokens';

describe('edit tokens', () => {
    it('are 256 random bits in the URL-safe alphabet, and never repeat', () => {
        const a = newEditToken();
        expect(isEditToken(a)).toBe(true);
        expect(a).toHaveLength(43);
        expect(newEditToken()).not.toBe(a);
    });

    it('are stored as a one-way hash, not the token', () => {
        const token = newEditToken();
        expect(hashEditToken(token)).toMatch(/^[0-9a-f]{64}$/);
        expect(hashEditToken(token)).not.toContain(token);
        expect(hashEditToken(token)).toBe(hashEditToken(token));
    });

    it('anything that is not a token shape is refused before it reaches the database', () => {
        for (const value of ['', 'short', 'a'.repeat(44), `${'a'.repeat(42)}/`, null, undefined, 5]) expect(isEditToken(value)).toBe(false);
    });
});

describe('secretsMatch', () => {
    it('matches equal secrets only, whatever their length', () => {
        expect(secretsMatch('abc', 'abc')).toBe(true);
        expect(secretsMatch('abc', 'abd')).toBe(false);
        expect(secretsMatch('abc', 'abcd')).toBe(false);
        expect(secretsMatch('', 'x')).toBe(false);
    });
});
