import { describe, expect, it } from 'vitest';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextConfig = require('../next.config.js') as { headers: () => Promise<{ source: string; headers: { key: string; value: string }[] }[]> };

/** What a request to `path` gets: the rules Next applies are every entry whose source matches, later ones adding to earlier ones. */
async function headersFor(path: string) {
    const rules = await nextConfig.headers();
    const matches = (source: string) => new RegExp(`^${source.replace('/:path*', '(?:/.*)?')}$`).test(path);
    return Object.fromEntries(rules.filter((rule) => matches(rule.source)).flatMap((rule) => rule.headers.map((h) => [h.key, h.value])));
}

describe('security headers', () => {
    it('every page and API response is nosniff, with a strict referrer policy and no camera, microphone or location', async () => {
        for (const path of ['/', '/speakers', '/api/sessions', '/api/speaker-photos/img-0123456789ab']) {
            const headers = await headersFor(path);
            expect(headers['X-Content-Type-Options'], path).toBe('nosniff');
            expect(headers['Referrer-Policy'], path).toBe('strict-origin-when-cross-origin');
            expect(headers['Permissions-Policy'], path).toMatch(/camera=\(\).*microphone=\(\).*geolocation=\(\)/);
        }
    });

    it('the admin screens cannot be framed and keep the popup sign-in working', async () => {
        for (const path of ['/admin/speakers', '/admin/agenda']) {
            const headers = await headersFor(path);
            expect(headers['X-Frame-Options'], path).toBe('DENY');
            expect(headers['Content-Security-Policy'], path).toBe("frame-ancestors 'none'");
            expect(headers['Cross-Origin-Opener-Policy'], path).toBe('same-origin-allow-popups');
        }
    });

    it('the public site is not given the admin-only headers (it can still be embedded and shared)', async () => {
        const headers = await headersFor('/speakers');
        expect(headers).not.toHaveProperty('X-Frame-Options');
        expect(headers).not.toHaveProperty('Content-Security-Policy');
        expect(headers).not.toHaveProperty('Cross-Origin-Opener-Policy');
    });
});
