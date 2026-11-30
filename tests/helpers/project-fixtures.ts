import { newProjectId } from '@/lib/ids';

/** A few bytes that start like a PNG: enough for the server's check of the real image type. */
export const PNG_BASE64 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]).toString('base64');
export const JPEG_BASE64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]).toString('base64');
export const NOT_AN_IMAGE_BASE64 = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>').toString('base64');

export const EVENT_CODE = 'Zagreb-Builds-26';

/** What the form sends (a valid submission); override single fields per test. */
export function submission(overrides: Record<string, unknown> = {}) {
    return {
        builderName: 'Ada Lovelace',
        title: 'Analytical Notes',
        description: 'A tool that turns notes into programs.',
        email: 'Ada@Example.com',
        githubUrl: 'https://github.com/ada/notes',
        deployUrl: 'https://notes.example.dev/app',
        code: EVENT_CODE,
        screenshot: PNG_BASE64,
        ...overrides,
    } as never;
}

/** A project document as stored, approved unless overridden. */
export function projectDoc(overrides: Record<string, unknown> = {}) {
    return {
        builderName: 'Ada Lovelace',
        title: 'Analytical Notes',
        description: 'A tool that turns notes into programs.',
        githubUrl: 'https://github.com/ada/notes',
        deployUrl: 'https://notes.example.dev/app',
        deployKey: 'notes.example.dev/app',
        screenshotId: 'scr-0123456789ab',
        editTokenHash: 'a'.repeat(64),
        isPublishable: true,
        needsReview: false,
        createdAt: 1000,
        updatedAt: 2000,
        ...overrides,
    };
}

export const someProjectId = newProjectId;
