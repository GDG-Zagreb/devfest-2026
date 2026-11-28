import { describe, expect, it } from 'vitest';

import { formatZagreb, formatZagrebClock, isoToZagrebLocal, zagrebLocalToIso } from '@/lib/zagreb-time';

describe('zagrebLocalToIso', () => {
    it('uses +01:00 in winter (the conference is on 5 Dec)', () => {
        expect(zagrebLocalToIso('2026-12-05T10:15')).toBe('2026-12-05T10:15:00+01:00');
    });

    it('uses +02:00 in summer', () => {
        expect(zagrebLocalToIso('2026-07-01T09:00')).toBe('2026-07-01T09:00:00+02:00');
    });

    it('picks the right offset on both sides of the daylight-saving switch (2026-03-29, 02:00 -> 03:00)', () => {
        expect(zagrebLocalToIso('2026-03-29T01:30')).toBe('2026-03-29T01:30:00+01:00');
        expect(zagrebLocalToIso('2026-03-29T03:30')).toBe('2026-03-29T03:30:00+02:00');
        expect(zagrebLocalToIso('2026-10-25T01:30')).toBe('2026-10-25T01:30:00+02:00');
        expect(zagrebLocalToIso('2026-10-25T04:30')).toBe('2026-10-25T04:30:00+01:00');
    });

    it.each(['', 'nonsense', '2026-12-05', '2026-12-05T10:15:00', '2026-13-05T10:15', '2026-02-30T10:15', '2026-12-05T25:00', '2026-12-05T10:75'])(
        'rejects %j',
        (value) => {
            expect(zagrebLocalToIso(value)).toBeNull();
        }
    );
});

describe('isoToZagrebLocal', () => {
    it('converts any offset to Zagreb wall-clock time', () => {
        expect(isoToZagrebLocal('2026-12-05T10:15:00+01:00')).toBe('2026-12-05T10:15');
        expect(isoToZagrebLocal('2026-12-05T09:15:00Z')).toBe('2026-12-05T10:15');
        expect(isoToZagrebLocal('2026-07-01T07:00:00Z')).toBe('2026-07-01T09:00');
    });

    it('round-trips with zagrebLocalToIso', () => {
        for (const local of ['2026-12-05T09:00', '2026-07-01T23:59', '2026-03-29T03:00']) {
            expect(isoToZagrebLocal(zagrebLocalToIso(local)!)).toBe(local);
        }
    });

    it('gives an empty string for nothing or garbage (an empty datetime-local input)', () => {
        expect(isoToZagrebLocal(undefined)).toBe('');
        expect(isoToZagrebLocal('')).toBe('');
        expect(isoToZagrebLocal('not a date')).toBe('');
    });
});

describe('display formats', () => {
    it('formatZagrebClock shows 24-hour Zagreb time whatever the stored offset', () => {
        expect(formatZagrebClock('2026-12-05T10:15:00+01:00')).toBe('10:15');
        expect(formatZagrebClock('2026-12-05T17:30:00+01:00')).toBe('17:30');
        expect(formatZagrebClock('2026-12-05T00:05:00+01:00')).toBe('00:05');
        expect(formatZagrebClock('2026-12-05T09:15:00Z')).toBe('10:15');
    });

    it('formatZagrebClock and formatZagreb return the input when it is not a date, and "" for nothing', () => {
        expect(formatZagrebClock('soon')).toBe('soon');
        expect(formatZagreb('soon')).toBe('soon');
        expect(formatZagreb(undefined)).toBe('');
    });

    it('formatZagreb shows date and time in Zagreb time', () => {
        expect(formatZagreb('2026-12-01T09:00:00+01:00')).toMatch(/1 Dec 2026,? 09:00/);
    });
});
