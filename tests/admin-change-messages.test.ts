import { describe, expect, it } from 'vitest';

import type { AdminSpeaker } from '@/app/admin/actions';
import type { AdminTimetableItem } from '@/app/admin/timetable-actions';
import { itemChangeNotice, itemCreatedNotice, itemDeletedNotice, speakerChangeNotice, speakerSavedNotice, STAGE_NAMES_NOTICE } from '@/components/admin/change-messages';

const ada = (overrides: Partial<AdminSpeaker> = {}): AdminSpeaker => ({
    id: 'ada',
    speakerName: 'Ada Lovelace',
    type: 'Talk',
    title: 'Notes',
    speakerInfo: '',
    info: '',
    imgSrc: '/api/speaker-photos/img-0123456789ab?v=1',
    isPublishable: false,
    isFeatured: false,
    status: 'hidden',
    ...overrides,
});

const item = (overrides: Partial<AdminTimetableItem> = {}): AdminTimetableItem => ({
    id: 'ses-0123456789ab',
    track: 'talks',
    kind: 'session',
    startTime: '2026-12-05T10:15:00+01:00',
    endTime: '2026-12-05T10:45:00+01:00',
    title: 'Opening talk',
    isPublishable: false,
    outcome: 'omitted',
    presenter: 'none',
    overlaps: [],
    ...overrides,
});

describe('speakerChangeNotice', () => {
    it('announces a speaker going live, and going hidden again', () => {
        expect(speakerChangeNotice(ada(), ada({ isPublishable: true, status: 'live' }))).toEqual({ tone: 'success', text: 'Ada Lovelace is now live on the site.' });
        expect(speakerChangeNotice(ada({ isPublishable: true, status: 'live' }), ada())).toEqual({ tone: 'success', text: 'Ada Lovelace is hidden from the site.' });
    });

    it('says scheduled, with the reveal time, not live, when the speaker is switched on with a future reveal', () => {
        const notice = speakerChangeNotice(ada(), ada({ isPublishable: true, status: 'scheduled', publishAt: '2026-12-01T09:00:00+01:00' }));
        expect(notice.text).toBe('Ada Lovelace stays hidden until 1 Dec 2026, 09:00, then goes live.');
    });

    it('announces featuring and unfeaturing, and explains a featured speaker who is not live yet', () => {
        const live = ada({ isPublishable: true, status: 'live' });
        expect(speakerChangeNotice(live, { ...live, isFeatured: true }).text).toBe('Ada Lovelace is featured on the landing page.');
        expect(speakerChangeNotice({ ...live, isFeatured: true }, live).text).toBe('Ada Lovelace is no longer featured.');
        expect(speakerChangeNotice(ada(), ada({ isFeatured: true })).text).toBe('Ada Lovelace is marked featured and appears on the landing page once live.');
    });

    it('announces both changes of one save (the Visibility dialog), in one message', () => {
        const text = speakerChangeNotice(ada(), ada({ isPublishable: true, isFeatured: true, status: 'live' })).text;
        expect(text).toBe('Ada Lovelace is now live on the site. Ada Lovelace is featured on the landing page.');
    });

    it('warns when the dates mean the speaker will not show, and when an unpublish time has passed', () => {
        expect(speakerChangeNotice(ada(), ada({ isPublishable: true, status: 'invalid' })).tone).toBe('warning');
        expect(speakerChangeNotice(ada({ status: 'live', isPublishable: true }), ada({ isPublishable: true, status: 'expired' })).text).toMatch(/no longer shown/);
    });

    it('still confirms a save that changed nothing', () => {
        expect(speakerChangeNotice(ada(), ada()).text).toBe('Saved Ada Lovelace. Nothing changed.');
    });
});

describe('speakerSavedNotice', () => {
    it('says a new speaker starts hidden', () => {
        expect(speakerSavedNotice(undefined, ada()).text).toBe('Ada Lovelace was added. They are hidden until you switch Published on.');
    });

    it('confirms an edit, and mentions a replaced photo', () => {
        expect(speakerSavedNotice(ada(), ada()).text).toBe('Saved the details of Ada Lovelace.');
        expect(speakerSavedNotice(ada(), ada({ imgSrc: '/api/speaker-photos/img-0123456789ab?v=2' })).text).toBe('Saved the details of Ada Lovelace. The photo was replaced.');
    });
});

describe('itemChangeNotice', () => {
    it('announces publishing and unpublishing an item', () => {
        expect(itemChangeNotice(item(), item({ isPublishable: true, outcome: 'shown' }))).toEqual({ tone: 'success', text: 'Opening talk is now on /agenda.' });
        expect(itemChangeNotice(item({ kind: 'break', isPublishable: true, outcome: 'shown' }), item({ kind: 'break', outcome: 'omitted' })).text).toBe('Opening talk is no longer on /agenda.');
    });

    it('warns when a switched-on session still shows "To be announced" because the presenter is not live', () => {
        const notice = itemChangeNotice(item(), item({ isPublishable: true, outcome: 'tba', presenter: 'not-live' }));
        expect(notice.tone).toBe('warning');
        expect(notice.text).toMatch(/shows "To be announced" because the presenter is not live/);
    });

    it('says an unpublished session is replaced by "To be announced"', () => {
        const notice = itemChangeNotice(item({ isPublishable: true, outcome: 'shown' }), item({ outcome: 'tba' }));
        expect(notice.text).toBe('Opening talk is switched off. /agenda shows "To be announced" in its place.');
    });

    it('confirms a plain edit and a move, and warns when the move overlaps another item', () => {
        expect(itemChangeNotice(item(), item({ title: 'Renamed' })).text).toBe('Saved Renamed.');
        const moved = itemChangeNotice(item(), item({ startTime: '2026-12-05T11:00:00+01:00', endTime: '2026-12-05T11:30:00+01:00' }));
        expect(moved).toEqual({ tone: 'success', text: 'Opening talk was moved.' });
        const clash = itemChangeNotice(item(), item({ track: 'workshops', overlaps: ['a', 'b'] }));
        expect(clash).toEqual({ tone: 'warning', text: 'Opening talk was moved. It overlaps 2 other items in the same column.' });
        expect(itemChangeNotice(item(), item({ track: 'builders', overlaps: ['a'] })).text).toMatch(/overlaps 1 other item in/);
    });

    it('falls back to the presenter name, then a generic label, when there is no title', () => {
        expect(itemChangeNotice(item(), item({ title: undefined, speakerName: 'Jasper' })).text).toBe('Saved Jasper.');
        expect(itemChangeNotice(item(), item({ title: undefined })).text).toBe('Saved The item.');
    });
});

describe('stage names', () => {
    it('has a confirmation', () => {
        expect(STAGE_NAMES_NOTICE.tone).toBe('success');
    });
});

describe('itemDeletedNotice', () => {
    it('says a visible item is gone from /agenda and the API, and keeps it short for one visitors never saw', () => {
        expect(itemDeletedNotice({ title: 'Opening', speakerName: undefined, outcome: 'shown' }).text).toBe(
            'Opening was deleted. It is gone from /agenda and the sessions API.'
        );
        expect(itemDeletedNotice({ title: undefined, speakerName: 'Ada', outcome: 'omitted' })).toEqual({ tone: 'success', text: 'Ada was deleted.' });
        expect(itemDeletedNotice(undefined).text).toBe('The item was deleted.');
    });
});

describe('itemCreatedNotice', () => {
    it('says the new item starts hidden, and warns when it overlaps another one', () => {
        expect(itemCreatedNotice(item())).toEqual({ tone: 'success', text: 'Opening talk was added. It is hidden until you switch Published on.' });
        const clash = itemCreatedNotice(item({ overlaps: ['a'] }));
        expect(clash.tone).toBe('warning');
        expect(clash.text).toMatch(/overlaps 1 other item in the same column/);
    });
});
