import { revalidatePath, updateTag } from 'next/cache';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ADMIN_TOKEN, db, fakeFirebaseAdmin, resetDb, signInAsAdmin, tokens } from './helpers/admin-mocks';
import { iso, NOW, speaker } from './helpers/fixtures';

vi.mock('@/lib/firebase-admin', () => fakeFirebaseAdmin());

import { getSpeakerPhoto, listSpeakers, saveSpeaker, updateSpeaker, type SpeakerInput } from '@/app/admin/actions';
import { MAX_FEATURED, UPLOADED_PHOTO_PREFIX, uploadedPhotoId } from '@/lib/speaker-constants';

// The first bytes decide the type, not what the browser claims. These are tiny but valid-looking images.
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0]).toString('base64');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString('base64');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(4)]).toString('base64');
const TEXT = Buffer.from('this is not an image at all').toString('base64');

const input = (overrides: Partial<SpeakerInput> = {}): SpeakerInput => ({
    speakerName: 'Grace Hopper',
    type: 'Talk',
    speakerInfo: 'Rear Admiral, US Navy',
    company: 'US Navy',
    name: 'Nanoseconds',
    info: 'How long is a nanosecond?',
    bio: 'Invented the compiler.',
    photo: JPEG,
    ...overrides,
});

let stranger: string;

beforeEach(() => {
    // The actions read the clock themselves, so pin it to the fixtures' "now".
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    resetDb();
    signInAsAdmin(vi.stubEnv.bind(vi));
    tokens.set('stranger', { email: 'stranger@example.com', email_verified: true });
    stranger = 'stranger';
    vi.mocked(updateTag).mockClear();
    vi.mocked(revalidatePath).mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
    vi.useRealTimers();
});

const ada = (overrides: Record<string, unknown> = {}) => ({ ...speaker(), order: 0, ...overrides });
/** The id the photo of a stored speaker lives under (taken from the speaker's imgSrc, like the site does). */
const photoIdOf = (speakerId: string) => uploadedPhotoId(String(db.read('speakers', speakerId)?.imgSrc)) ?? 'none';

describe('who may call the speaker actions', () => {
    it('refuses someone who is not on the allowlist, and writes and revalidates nothing', async () => {
        db.seed('speakers', { ada: ada() });

        const results = await Promise.all([
            listSpeakers(stranger),
            updateSpeaker(stranger, 'ada', { isPublishable: false }),
            saveSpeaker(stranger, null, input()),
            saveSpeaker(stranger, 'ada', input({ speakerName: 'Ada Lovelace' })),
            getSpeakerPhoto(stranger, 'ada'),
        ]);

        for (const result of results) expect(result).toMatchObject({ ok: false, error: expect.stringContaining('not allowed') });
        expect(db.writes).toEqual([]);
        expect(db.read('speakers', 'ada')?.isPublishable).toBe(true);
        expect(updateTag).not.toHaveBeenCalled();
        expect(revalidatePath).not.toHaveBeenCalled();
    });

    it('refuses a call with no token', async () => {
        expect(await updateSpeaker(undefined as unknown as string, 'ada', { isPublishable: false })).toMatchObject({ ok: false, error: 'Not signed in.' });
    });
});

describe('listSpeakers', () => {
    it('returns every speaker, hidden ones too, in order, with the status the organizer sees', async () => {
        db.seed('speakers', {
            live: ada({ speakerName: 'Live', order: 1 }),
            hidden: ada({ speakerName: 'Hidden', order: 2, isPublishable: false }),
            scheduled: ada({ speakerName: 'Scheduled', order: 3, publishAt: iso(5) }),
            expired: ada({ speakerName: 'Expired', order: 4, unpublishAt: iso(-1) }),
            // A reveal time in the past with the switch on is live.
            revealed: ada({ speakerName: 'Revealed', order: 5, publishAt: iso(-100) }),
        });
        const result = await listSpeakers(ADMIN_TOKEN);
        expect(result.ok && result.data.map((s) => [s.speakerName, s.status])).toEqual([
            ['Live', 'live'],
            ['Hidden', 'hidden'],
            ['Scheduled', 'scheduled'],
            ['Expired', 'expired'],
            ['Revealed', 'live'],
        ]);
    });
});

describe('updateSpeaker', () => {
    beforeEach(() => {
        db.seed('speakers', { ada: ada({ isPublishable: false }) });
    });

    it('applies a visibility change and expires the caches for every page that shows speakers', async () => {
        const result = await updateSpeaker(ADMIN_TOKEN, 'ada', { isPublishable: true, isFeatured: true, publishAt: null });
        expect(result).toMatchObject({ ok: true, data: { id: 'ada', isPublishable: true, isFeatured: true, status: 'live' } });
        expect(db.read('speakers', 'ada')).toMatchObject({ isPublishable: true, isFeatured: true });

        expect(updateTag).toHaveBeenCalledWith('speakers');
        expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual(['/', '/agenda', '/speakers']);
    });

    it('schedules a reveal with publishAt, and clears fields set to null (the field is removed, not stored as null)', async () => {
        const result = await updateSpeaker(ADMIN_TOKEN, 'ada', { isPublishable: true, publishAt: iso(24), unpublishAt: null });
        expect(result).toMatchObject({ ok: true, data: { status: 'scheduled' } });
        expect(db.read('speakers', 'ada')?.publishAt).toBe(iso(24));

        await updateSpeaker(ADMIN_TOKEN, 'ada', { publishAt: null });
        expect(db.read('speakers', 'ada')).not.toHaveProperty('publishAt');
    });

    it('refuses fields the admin may not change, so a forged request cannot rewrite the speaker', async () => {
        const result = await updateSpeaker(ADMIN_TOKEN, 'ada', { speakerName: 'Hacked', imgSrc: 'x' } as never);
        expect(result).toEqual({ ok: false, error: 'Cannot change "speakerName".' });
        expect(db.writes).toEqual([]);
    });

    it.each([
        ['isPublishable', { isPublishable: 'true' }],
        ['isFeatured', { isFeatured: 1 }],
        ['publishAt', { publishAt: 5 }],
    ])('refuses a wrongly typed %s', async (_key, patch) => {
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', patch as never)).toMatchObject({ ok: false });
        expect(db.writes).toEqual([]);
    });

    it('refuses bad schedules: no offset, unparseable, unpublish before publish', async () => {
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { publishAt: '2026-12-01T09:00:00' })).toMatchObject({ ok: false, error: expect.stringContaining('publishAt') });
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { publishAt: 'tomorrow' })).toMatchObject({ ok: false });
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { publishAt: iso(5), unpublishAt: iso(2) })).toMatchObject({
            ok: false,
            error: expect.stringContaining('unpublishAt must be after publishAt'),
        });
        expect(db.writes).toEqual([]);
        expect(updateTag).not.toHaveBeenCalled();
    });

    it('validates a new date against the stored one (unpublishAt must follow the existing publishAt)', async () => {
        db.seed('speakers', { ada: ada({ publishAt: iso(10) }) });
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { unpublishAt: iso(1) })).toMatchObject({ ok: false });
    });

    it('refuses an empty change, an unknown speaker, and ids that point outside the collection', async () => {
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', {})).toEqual({ ok: false, error: 'Nothing to change.' });
        expect(await updateSpeaker(ADMIN_TOKEN, 'nobody', { isPublishable: true })).toEqual({ ok: false, error: 'Speaker not found.' });
        expect(await updateSpeaker(ADMIN_TOKEN, 'a/b', { isPublishable: true })).toEqual({ ok: false, error: 'Invalid speaker.' });
        expect(await updateSpeaker(ADMIN_TOKEN, '', { isPublishable: true })).toEqual({ ok: false, error: 'Invalid speaker.' });
        expect(await updateSpeaker(ADMIN_TOKEN, 'ada', null as never)).toEqual({ ok: false, error: 'Invalid change.' });
    });

    describe(`featured limit (MAX_FEATURED = ${MAX_FEATURED})`, () => {
        const fill = (count: number) =>
            db.seed(
                'speakers',
                Object.fromEntries(Array.from({ length: count }, (_, i) => [`f${i}`, ada({ speakerName: `F${i}`, order: i + 1, isFeatured: true })]))
            );

        it('refuses to feature one more than the limit', async () => {
            fill(MAX_FEATURED);
            const result = await updateSpeaker(ADMIN_TOKEN, 'ada', { isFeatured: true });
            expect(result).toEqual({ ok: false, error: `At most ${MAX_FEATURED} speakers can be featured. Turn one off first.` });
            expect(db.read('speakers', 'ada')?.isFeatured).toBe(false);
        });

        it('allows the last free slot', async () => {
            fill(MAX_FEATURED - 1);
            expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { isFeatured: true })).toMatchObject({ ok: true });
        });

        it('does not count a speaker who is already featured again, and lets one be turned off when full', async () => {
            fill(MAX_FEATURED);
            expect(await updateSpeaker(ADMIN_TOKEN, 'f0', { isFeatured: true, isPublishable: true })).toMatchObject({ ok: true });
            expect(await updateSpeaker(ADMIN_TOKEN, 'f0', { isFeatured: false })).toMatchObject({ ok: true });
            expect(await updateSpeaker(ADMIN_TOKEN, 'ada', { isFeatured: true })).toMatchObject({ ok: true });
        });
    });
});

describe('saveSpeaker: creating', () => {
    it('creates a speaker that starts hidden and not featured, with a slug id, an uploaded-photo path and the next order', async () => {
        db.seed('speakers', { ada: ada({ order: 4 }) });
        const result = await saveSpeaker(ADMIN_TOKEN, null, input({ speakerName: 'Đuro Šimić' }));

        expect(result).toMatchObject({ ok: true, data: { id: 'duro-simic', status: 'hidden', isPublishable: false, isFeatured: false } });
        const stored = db.read('speakers', 'duro-simic');
        expect(stored).toMatchObject({ isPublishable: false, isFeatured: false, order: 5, type: 'Talk' });
        // The photo has its own opaque id: nothing of the speaker's name is in the public photo URL.
        expect(stored?.imgSrc).toMatch(new RegExp(`^${UPLOADED_PHOTO_PREFIX}img-[0-9a-f]{12}\\?v=\\d+$`));
        expect(db.read('speakerPhotos', photoIdOf('duro-simic'))).toMatchObject({ contentType: 'image/jpeg' });
        expect(db.read('speakerPhotos', 'duro-simic')).toBeUndefined();
        expect(updateTag).toHaveBeenCalledWith('speakers');
    });

    it('leaves empty optional fields out and trims the rest', async () => {
        await saveSpeaker(ADMIN_TOKEN, null, input({ company: '  ', bio: '', name: '  Padded  ' }));
        const stored = db.read('speakers', 'grace-hopper');
        expect(stored).not.toHaveProperty('company');
        expect(stored).not.toHaveProperty('bio');
        expect(stored?.name).toBe('Padded');
    });

    it('needs a photo', async () => {
        expect(await saveSpeaker(ADMIN_TOKEN, null, input({ photo: undefined }))).toEqual({ ok: false, error: 'Add a photo.' });
        expect(db.writes).toEqual([]);
    });

    it('refuses a duplicate name in any capitalisation, and a name with no letters or digits', async () => {
        db.seed('speakers', { ada: ada() });
        expect(await saveSpeaker(ADMIN_TOKEN, null, input({ speakerName: 'ADA LOVELACE' }))).toEqual({ ok: false, error: 'A speaker with this name already exists.' });
        expect(await saveSpeaker(ADMIN_TOKEN, null, input({ speakerName: '!!!' }))).toEqual({ ok: false, error: 'Name must contain letters or digits.' });
    });

    it.each([
        ['Name is required.', { speakerName: ' ' }],
        ['Role and company line is required.', { speakerInfo: '' }],
        ['Talk title is required.', { name: '' }],
        ['Talk description is required.', { info: '' }],
        ['Name is too long (max 80 characters).', { speakerName: 'x'.repeat(81) }],
        ['Talk description is too long (max 1500 characters).', { info: 'x'.repeat(1501) }],
        ['Bio is too long (max 1200 characters).', { bio: 'x'.repeat(1201) }],
        ['Type must be Talk, Workshop or Pitch.', { type: 'Keynote' }],
        ['Type must be Talk, Workshop or Pitch.', { type: 'talk' }],
    ])('says "%s"', async (message, overrides) => {
        expect(await saveSpeaker(ADMIN_TOKEN, null, input(overrides))).toEqual({ ok: false, error: message });
        expect(db.writes).toEqual([]);
    });

    it.each(['Talk', 'Workshop', 'Pitch'])('accepts the %s type', async (type) => {
        expect(await saveSpeaker(ADMIN_TOKEN, null, input({ type }))).toMatchObject({ ok: true, data: { type } });
    });

    describe('photos', () => {
        it('recognises JPEG, PNG and WebP by their bytes', async () => {
            const types = [] as unknown[];
            for (const [name, photo] of [['A One', JPEG], ['B Two', PNG], ['C Three', WEBP]] as const) {
                await saveSpeaker(ADMIN_TOKEN, null, input({ speakerName: name, photo }));
                types.push(db.read('speakerPhotos', photoIdOf(name.toLowerCase().replace(' ', '-')))?.contentType);
            }
            expect(types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
        });

        it('refuses data that is not an image, whatever the browser claimed', async () => {
            expect(await saveSpeaker(ADMIN_TOKEN, null, input({ photo: TEXT }))).toEqual({ ok: false, error: 'The photo must be a JPEG, PNG or WebP image.' });
        });

        it('refuses a photo that is not base64, and one that is too large for a Firestore document', async () => {
            expect(await saveSpeaker(ADMIN_TOKEN, null, input({ photo: 'data:image/png;base64,AAAA' }))).toEqual({ ok: false, error: 'The photo could not be read. Try another file.' });
            const huge = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(450_001)]).toString('base64');
            expect(await saveSpeaker(ADMIN_TOKEN, null, input({ photo: huge }))).toEqual({ ok: false, error: 'The photo is too large. Try a smaller image.' });
            expect(db.writes).toEqual([]);
        });

        it('getSpeakerPhoto returns the stored photo, null when there is none, and refuses odd ids', async () => {
            await saveSpeaker(ADMIN_TOKEN, null, input());
            expect(await getSpeakerPhoto(ADMIN_TOKEN, 'grace-hopper')).toEqual({ ok: true, data: { contentType: 'image/jpeg', base64: JPEG } });
            expect(await getSpeakerPhoto(ADMIN_TOKEN, 'nobody')).toEqual({ ok: true, data: null });
            db.seed('speakers', { ada: ada() }); // a static (archive style) photo has nothing stored in Firestore
            expect(await getSpeakerPhoto(ADMIN_TOKEN, 'ada')).toEqual({ ok: true, data: null });
            expect(await getSpeakerPhoto(ADMIN_TOKEN, '../speakers')).toEqual({ ok: false, error: 'Invalid speaker.' });
        });
    });
});

describe('saveSpeaker: editing', () => {
    beforeEach(() => {
        db.seed('speakers', { ada: ada({ isPublishable: true, isFeatured: true, company: 'Engine Co.', bio: 'Old bio' }) });
    });

    it('changes the text but leaves visibility, featured and order alone', async () => {
        const result = await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Lovelace', name: 'New title', photo: undefined }));
        expect(result).toMatchObject({ ok: true, data: { title: 'New title', isPublishable: true, isFeatured: true } });
        expect(db.read('speakers', 'ada')).toMatchObject({ name: 'New title', isPublishable: true, isFeatured: true, order: 0 });
        expect(db.read('speakers', 'ada')?.imgSrc).toBe(ada().imgSrc);
        expect(db.read('speakerPhotos', 'ada')).toBeUndefined();
    });

    it('cannot rename a speaker, because the timetable and sessions refer to the name', async () => {
        const result = await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Byron' }));
        expect(result).toEqual({ ok: false, error: 'The speaker name cannot be changed because sessions refer to it.' });
        expect(db.writes).toEqual([]);
    });

    it('removes company and bio when they are emptied', async () => {
        await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Lovelace', company: '', bio: '', photo: undefined }));
        expect(db.read('speakers', 'ada')).not.toHaveProperty('company');
        expect(db.read('speakers', 'ada')).not.toHaveProperty('bio');
    });

    it('a first uploaded photo gets an opaque id, not the speaker slug', async () => {
        await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Lovelace', photo: PNG }));
        expect(db.read('speakerPhotos', photoIdOf('ada'))).toMatchObject({ contentType: 'image/png' });
        expect(db.read('speakerPhotos', 'ada')).toBeUndefined();
        expect(db.read('speakers', 'ada')?.imgSrc).toMatch(/^\/api\/speaker-photos\/img-[0-9a-f]{12}\?v=\d+$/);
    });

    it('replacing a photo keeps its id (so the URL stays valid) and bumps the cache-busting version', async () => {
        db.seed('speakers', { ada: ada({ imgSrc: '/api/speaker-photos/img-0123456789ab?v=1' }) });
        db.seed('speakerPhotos', { 'img-0123456789ab': { data: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg', updatedAt: 1 } });
        await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Lovelace', photo: PNG }));
        expect(db.read('speakerPhotos', 'img-0123456789ab')).toMatchObject({ contentType: 'image/png' });
        const imgSrc = String(db.read('speakers', 'ada')?.imgSrc);
        expect(imgSrc).toMatch(/^\/api\/speaker-photos\/img-0123456789ab\?v=\d+$/);
        expect(imgSrc).not.toBe('/api/speaker-photos/img-0123456789ab?v=1');
    });

    it('refuses an unknown speaker and bad ids', async () => {
        expect(await saveSpeaker(ADMIN_TOKEN, 'nobody', input())).toEqual({ ok: false, error: 'Speaker not found.' });
        expect(await saveSpeaker(ADMIN_TOKEN, 'a/b', input())).toEqual({ ok: false, error: 'Invalid speaker.' });
    });

    it('expires the caches after a successful save only', async () => {
        await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Nope' }));
        expect(updateTag).not.toHaveBeenCalled();
        await saveSpeaker(ADMIN_TOKEN, 'ada', input({ speakerName: 'Ada Lovelace', photo: undefined }));
        expect(updateTag).toHaveBeenCalledWith('speakers');
        expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path)).toContain('/agenda');
    });
});
