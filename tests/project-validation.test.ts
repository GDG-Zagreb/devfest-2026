import { describe, expect, it } from 'vitest';

import { cleanDeployUrl, cleanEmail, cleanGithubUrl, cleanProjectInput, deployKey, projectFieldErrors, ProjectInputError, withScheme } from '@/lib/project-validation';

const bad = (run: () => unknown, message: RegExp) => expect(run).toThrow(message);

describe('cleanGithubUrl', () => {
    it('accepts a repository and normalises it', () => {
        expect(cleanGithubUrl('https://github.com/ada/notes')).toBe('https://github.com/ada/notes');
        expect(cleanGithubUrl(' https://www.github.com/ada/notes.git/ ')).toBe('https://github.com/ada/notes');
        expect(cleanGithubUrl('https://github.com/ada/notes/tree/main/src?tab=x#y')).toBe('https://github.com/ada/notes');
    });

    it('refuses other hosts, look-alikes, other schemes and pages that are not a repository', () => {
        bad(() => cleanGithubUrl('https://gitlab.com/ada/notes'), /github\.com/);
        bad(() => cleanGithubUrl('https://github.com.evil.dev/ada/notes'), /github\.com/);
        bad(() => cleanGithubUrl('https://evil.dev/github.com/ada/notes'), /github\.com/);
        bad(() => cleanGithubUrl('http://github.com/ada/notes'), /https/);
        expect(() => cleanGithubUrl('javascript:alert(1)')).toThrow(ProjectInputError);
        bad(() => cleanGithubUrl('https://github.com/ada'), /repository/);
        bad(() => cleanGithubUrl('https://github.com/'), /repository/);
        bad(() => cleanGithubUrl('https://user:pw@github.com/ada/notes'), /username or password/);
    });
});

describe('cleanDeployUrl', () => {
    it('accepts a public https address and drops the fragment', () => {
        expect(cleanDeployUrl('https://notes.example.dev/app#top')).toBe('https://notes.example.dev/app');
        expect(cleanDeployUrl('https://notes.example.dev')).toBe('https://notes.example.dev/');
        expect(cleanDeployUrl('https://app.vercel.app/?lang=hr')).toBe('https://app.vercel.app/?lang=hr');
    });

    it.each([
        'http://notes.example.dev',
        'ftp://notes.example.dev',
        'javascript:alert(1)',
        'data:text/html,<script>alert(1)</script>',
        'https://localhost/app',
        'https://127.0.0.1/app',
        'https://192.168.1.10/app',
        'https://2130706433/app',
        'https://0x7f000001/app',
        'https://[::1]/app',
        'https://intranet/app',
        'https://printer.local/app',
        'https://notes.example.dev:8443/app',
        'https://user:secret@notes.example.dev/app',
        'not a url',
        '',
    ])('refuses %s', (value) => {
        expect(() => cleanDeployUrl(value)).toThrow(ProjectInputError);
    });

    it('refuses an address over the length limit', () => {
        bad(() => cleanDeployUrl(`https://notes.example.dev/${'a'.repeat(300)}`), /too long/);
    });
});

describe('deployKey', () => {
    it('treats case and a trailing slash as the same project, but not a different path', () => {
        expect(deployKey('https://Notes.Example.dev/app/')).toBe(deployKey('https://notes.example.dev/app'));
        expect(deployKey('https://notes.example.dev/app')).not.toBe(deployKey('https://notes.example.dev/other'));
    });
});

describe('cleanEmail', () => {
    it('trims and lowercases', () => expect(cleanEmail('  Ada@Example.COM ')).toBe('ada@example.com'));

    it.each(['', 'ada', 'ada@', '@example.com', 'ada@example', 'a b@example.com', 'a@b@example.com'])('refuses %j', (value) => {
        expect(() => cleanEmail(value)).toThrow(ProjectInputError);
    });
});

describe('cleanProjectInput', () => {
    const valid = {
        builderName: ' Ada   Lovelace ',
        title: 'Analytical Notes',
        description: 'Line one.\r\n\r\n\r\n\r\nLine two.',
        email: 'ada@example.com',
        githubUrl: 'https://github.com/ada/notes',
        deployUrl: 'https://notes.example.dev/app',
    };

    it('trims, collapses spaces in one-line fields and tidies line breaks in the description', () => {
        expect(cleanProjectInput(valid)).toMatchObject({ builderName: 'Ada Lovelace', description: 'Line one.\n\nLine two.' });
    });

    it('requires every field and enforces the length limits, with readable messages', () => {
        for (const key of ['builderName', 'title', 'description', 'email', 'githubUrl', 'deployUrl']) {
            expect(() => cleanProjectInput({ ...valid, [key]: '  ' }), key).toThrow(ProjectInputError);
        }
        bad(() => cleanProjectInput({ ...valid, builderName: 'x'.repeat(81) }), /Your name is too long \(max 80 characters\)/);
        bad(() => cleanProjectInput({ ...valid, title: 'x'.repeat(101) }), /Project title is too long \(max 100/);
        bad(() => cleanProjectInput({ ...valid, description: 'x'.repeat(501) }), /Description is too long \(max 500/);
    });

    it('refuses non-text values, control characters and a non-object', () => {
        bad(() => cleanProjectInput({ ...valid, title: 5 }), /must be text/);
        bad(() => cleanProjectInput({ ...valid, title: 'a\u0000b' }), /not allowed/);
        for (const input of [null, 'x', ['a'], undefined]) bad(() => cleanProjectInput(input), /Invalid project/);
    });

    it('keeps text as plain text (markup is stored as typed, and rendered as text by React)', () => {
        expect(cleanProjectInput({ ...valid, title: '<b>Bold</b> & co' }).title).toBe('<b>Bold</b> & co');
    });
});

describe('links typed without https://', () => {
    it('get https:// put in front (people type ah-studio.net)', () => {
        expect(cleanDeployUrl('ah-studio.net')).toBe('https://ah-studio.net/');
        expect(cleanDeployUrl('  www.ah-studio.net/app ')).toBe('https://www.ah-studio.net/app');
        expect(cleanGithubUrl('github.com/ada/notes')).toBe('https://github.com/ada/notes');
        expect(withScheme('ah-studio.net')).toBe('https://ah-studio.net');
        expect(withScheme(' https://ah-studio.net ')).toBe('https://ah-studio.net');
    });

    it('anything that already has a scheme is judged as typed, so it cannot be smuggled in', () => {
        for (const value of ['http://ah-studio.net', 'javascript:alert(1)', 'data:text/html,x', 'ftp://ah-studio.net', 'localhost:3000/app', 'user:pw@ah-studio.net', 'file:///etc/passwd']) {
            expect(() => cleanDeployUrl(value), value).toThrow(ProjectInputError);
        }
    });

    it('a bare internal or numeric address is still refused', () => {
        for (const value of ['localhost', '127.0.0.1', '127.0.0.1:8080', '192.168.1.5/app', 'intranet']) expect(() => cleanDeployUrl(value), value).toThrow(ProjectInputError);
    });

    it('still reports an empty field as missing, not as a bad address', () => {
        expect(() => cleanDeployUrl('')).toThrow(/is required/);
        expect(() => cleanDeployUrl('   ')).toThrow(/is required/);
    });
});

describe('projectFieldErrors', () => {
    const valid = { builderName: 'Ada', title: 'Notes', description: 'Text', email: 'ada@example.com', githubUrl: 'https://github.com/a/b', deployUrl: 'ah-studio.net' };

    it('is empty for a valid project, including a link without https://', () => {
        expect(projectFieldErrors(valid)).toEqual({});
    });

    it('reports every problem at once, one message per field, so each can be shown next to its field', () => {
        expect(projectFieldErrors({ ...valid, builderName: '', email: 'nope', githubUrl: 'https://gitlab.com/a/b', deployUrl: 'http://x.dev' })).toEqual({
            builderName: 'Your name is required.',
            email: 'Enter a valid email address.',
            githubUrl: 'GitHub link must be on github.com.',
            deployUrl: 'Live demo link must start with https://.',
        });
    });

    it('treats missing keys as empty', () => {
        expect(Object.keys(projectFieldErrors({}))).toEqual(['builderName', 'title', 'description', 'email', 'githubUrl', 'deployUrl']);
    });

    it('gives the same verdict as the full check (they share one set of rules)', () => {
        const bad = { ...valid, title: 'x'.repeat(101) };
        expect(projectFieldErrors(bad).title).toMatch(/too long/);
        expect(() => cleanProjectInput(bad)).toThrow(/Project title is too long/);
    });
});
