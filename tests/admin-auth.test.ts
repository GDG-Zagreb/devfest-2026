import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_EMAIL, ADMIN_TOKEN, fakeFirebaseAdmin, signInAsAdmin, tokens, verifyIdToken } from './helpers/admin-mocks';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { AdminError, guard, requireAdmin } from '@/lib/admin-auth';

const NOT_ALLOWED = 'This Google account is not allowed to manage the site.';

beforeEach(() => {
    signInAsAdmin(vi.stubEnv.bind(vi));
    verifyIdToken.mockClear();
});

describe('requireAdmin', () => {
    it('accepts a verified token whose email is on the list, whatever the capitalisation', async () => {
        await expect(requireAdmin(ADMIN_TOKEN)).resolves.toBe(ADMIN_EMAIL);
    });

    it('trims spaces around the comma-separated emails', async () => {
        tokens.set('other', { email: 'other@example.com', email_verified: true });
        await expect(requireAdmin('other')).resolves.toBe('other@example.com');
    });

    it('lets nobody in when ADMIN_EMAILS is unset or empty', async () => {
        for (const value of [undefined, '', ' , ,']) {
            if (value === undefined) vi.stubEnv('ADMIN_EMAILS', undefined as unknown as string);
            else vi.stubEnv('ADMIN_EMAILS', value);
            await expect(requireAdmin(ADMIN_TOKEN)).rejects.toThrow(NOT_ALLOWED);
        }
    });

    it('rejects a verified account that is not on the list', async () => {
        tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
        await expect(requireAdmin('stranger')).rejects.toThrow(NOT_ALLOWED);
    });

    it('rejects an allowlisted email that Google has not verified (anyone can claim an address)', async () => {
        tokens.set('unverified', { email: ADMIN_EMAIL, email_verified: false });
        await expect(requireAdmin('unverified')).rejects.toThrow(NOT_ALLOWED);
        tokens.set('unknown', { email: ADMIN_EMAIL });
        await expect(requireAdmin('unknown')).rejects.toThrow(NOT_ALLOWED);
    });

    it('rejects a token without an email', async () => {
        tokens.set('no-email', { email_verified: true });
        await expect(requireAdmin('no-email')).rejects.toThrow(NOT_ALLOWED);
    });

    it('rejects a token the Admin SDK does not accept (expired, forged)', async () => {
        await expect(requireAdmin('forged')).rejects.toThrow('Your session expired. Sign in again.');
    });

    it('tells an expired token apart from a server problem, and logs the latter', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        verifyIdToken.mockRejectedValueOnce(Object.assign(new Error('expired'), { code: 'auth/id-token-expired' }));
        await expect(requireAdmin(ADMIN_TOKEN)).rejects.toThrow('Your session expired. Sign in again.');
        expect(log).not.toHaveBeenCalled();

        // e.g. the auth code failing to load on an old Node, or Google's keys not reachable: signing in again will not help.
        verifyIdToken.mockRejectedValueOnce(new Error('ERR_REQUIRE_ESM'));
        await expect(requireAdmin(ADMIN_TOKEN)).rejects.toThrow('The server could not verify your sign-in.');
        expect(log).toHaveBeenCalledOnce();
    });

    it('asks Firebase to check revocation, so removing an organizer takes effect at once, not when their token expires', async () => {
        await requireAdmin(ADMIN_TOKEN);
        expect(verifyIdToken).toHaveBeenCalledWith(ADMIN_TOKEN, true);
    });

    it.each(['auth/id-token-revoked', 'auth/user-disabled'])('a %s token is refused as an expired session, without logging a server error', async (code) => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        verifyIdToken.mockRejectedValueOnce(Object.assign(new Error(code), { code }));
        await expect(requireAdmin(ADMIN_TOKEN)).rejects.toThrow('Your session expired. Sign in again.');
        expect(log).not.toHaveBeenCalled();
    });

    it.each([undefined, null, '', 42, {}])('rejects a missing or non-string token (%j) without asking Google', async (token) => {
        await expect(requireAdmin(token)).rejects.toThrow('Not signed in.');
        expect(verifyIdToken).not.toHaveBeenCalled();
    });

    it('refuses everything when Firebase is not configured on the server', async () => {
        vi.stubEnv('GOOGLE_APPLICATION_CREDENTIALS', '');
        vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
        await expect(requireAdmin(ADMIN_TOKEN)).rejects.toThrow('Firebase is not configured on the server.');
    });

    it('the access-denied message keeps the "not allowed" wording the admin screen string-matches', () => {
        expect(NOT_ALLOWED).toContain('not allowed');
    });
});

describe('guard', () => {
    it('runs the action for an admin and wraps the result', async () => {
        const run = vi.fn(async () => 'done');
        await expect(guard(ADMIN_TOKEN, run)).resolves.toEqual({ ok: true, data: 'done' });
        expect(run).toHaveBeenCalledOnce();
    });

    it('never runs the action for someone who is not allowed', async () => {
        const run = vi.fn(async () => 'done');
        tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
        await expect(guard('stranger', run)).resolves.toEqual({ ok: false, error: NOT_ALLOWED });
        await expect(guard(undefined, run)).resolves.toEqual({ ok: false, error: 'Not signed in.' });
        expect(run).not.toHaveBeenCalled();
    });

    it('passes an AdminError message through to the organizer', async () => {
        const result = await guard(ADMIN_TOKEN, async () => {
            throw new AdminError('Speaker not found.');
        });
        expect(result).toEqual({ ok: false, error: 'Speaker not found.' });
    });

    it('hides the details of any other error and logs it', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const result = await guard(ADMIN_TOKEN, async () => {
            throw new Error('PERMISSION_DENIED: secret internals');
        });
        expect(result).toEqual({ ok: false, error: 'Something went wrong. Try again.' });
        expect(JSON.stringify(result)).not.toContain('secret');
        expect(log).toHaveBeenCalled();
    });
});
