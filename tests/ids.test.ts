import { describe, expect, it } from 'vitest';

import { isPhotoId, isProjectId, isScreenshotId, isSessionId, newPhotoId, newProjectId, newScreenshotId, newSessionId } from '@/lib/ids';
import { uploadedPhotoId } from '@/lib/speaker-constants';

describe('public ids', () => {
    it('are prefixed, random hex, and safe for urls and document ids', () => {
        expect(newSessionId()).toMatch(/^ses-[0-9a-f]{12}$/);
        expect(newPhotoId()).toMatch(/^img-[0-9a-f]{12}$/);
    });

    it('do not repeat', () => {
        expect(new Set(Array.from({ length: 500 }, newSessionId)).size).toBe(500);
        expect(new Set(Array.from({ length: 500 }, newPhotoId)).size).toBe(500);
    });

    it('the validators accept what is generated and reject name or time based ids', () => {
        expect(isSessionId(newSessionId())).toBe(true);
        expect(isPhotoId(newPhotoId())).toBe(true);
        for (const old of ['1015-talks', 'danny-preussler', 'ses-123', 'ses-3fa9c27b01deXX', 'img-3fa9c27b01de']) expect(isSessionId(old), old).toBe(false);
        for (const old of ['danny-preussler', 'img-123', 'ses-3fa9c27b01de']) expect(isPhotoId(old), old).toBe(false);
    });
});

describe('uploadedPhotoId', () => {
    it('reads the id out of an uploaded photo imgSrc, with or without the version', () => {
        expect(uploadedPhotoId('/api/speaker-photos/img-9b1e44d0a7c2?v=1795873451827')).toBe('img-9b1e44d0a7c2');
        expect(uploadedPhotoId('/api/speaker-photos/img-9b1e44d0a7c2')).toBe('img-9b1e44d0a7c2');
    });

    it('is null for static (archive) photos and empty values', () => {
        expect(uploadedPhotoId('/speaker-photos/2025/herak-ivan.jpeg')).toBeNull();
        expect(uploadedPhotoId('')).toBeNull();
        expect(uploadedPhotoId('/api/speaker-photos/')).toBeNull();
    });
});

describe('project ids', () => {
    it('projects are prj-<12 hex> and screenshots scr-<12 hex>, never repeated, and each validator rejects the other kinds', () => {
        expect(newProjectId()).toMatch(/^prj-[0-9a-f]{12}$/);
        expect(newScreenshotId()).toMatch(/^scr-[0-9a-f]{12}$/);
        expect(new Set(Array.from({ length: 500 }, newProjectId)).size).toBe(500);
        expect(isProjectId(newProjectId())).toBe(true);
        expect(isScreenshotId(newScreenshotId())).toBe(true);
        for (const other of [newSessionId(), newPhotoId(), newScreenshotId(), '', '../x', 'prj-xyz', 'PRJ-0123456789ab']) expect(isProjectId(other), other).toBe(false);
        for (const other of [newSessionId(), newPhotoId(), newProjectId(), '', 'scr-xyz']) expect(isScreenshotId(other), other).toBe(false);
    });
});
