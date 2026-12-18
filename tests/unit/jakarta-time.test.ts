import { afterEach, describe, expect, it } from 'vitest';
import { jakartaDayRangeUtc, toJakartaDateString, toJakartaMonthFolder } from '@/lib/time/jakarta';

describe('jakartaDayRangeUtc', () => {
  it('maps a Jakarta calendar day to a half-open UTC range', () => {
    const { start, endExclusive } = jakartaDayRangeUtc('2026-12-18');
    expect(start.toISOString()).toBe('2026-12-17T17:00:00.000Z');
    expect(endExclusive.toISOString()).toBe('2026-12-18T17:00:00.000Z');
  });

  it('rolls over month and year ends', () => {
    expect(jakartaDayRangeUtc('2026-12-31').endExclusive.toISOString()).toBe(
      '2026-12-31T17:00:00.000Z'
    );
    expect(jakartaDayRangeUtc('2027-01-01').start.toISOString()).toBe(
      '2026-12-31T17:00:00.000Z'
    );
  });

  it('honours an explicit time zone', () => {
    const { start, endExclusive } = jakartaDayRangeUtc('2026-12-18', 'Asia/Makassar');
    expect(start.toISOString()).toBe('2026-12-17T16:00:00.000Z');
    expect(endExclusive.toISOString()).toBe('2026-12-18T16:00:00.000Z');
  });

  describe('APP_TIMEZONE', () => {
    const prev = process.env.APP_TIMEZONE;
    afterEach(() => {
      if (prev === undefined) delete process.env.APP_TIMEZONE;
      else process.env.APP_TIMEZONE = prev;
    });
    it('is used as the default zone', () => {
      process.env.APP_TIMEZONE = 'Asia/Jayapura';
      expect(jakartaDayRangeUtc('2026-12-18').start.toISOString()).toBe(
        '2026-12-17T15:00:00.000Z'
      );
    });
  });
});

describe('toJakartaDateString', () => {
  it('returns the Jakarta calendar date of an instant', () => {
    expect(toJakartaDateString(new Date('2026-12-17T17:30:00Z'))).toBe('2026-12-18');
    expect(toJakartaDateString(new Date('2026-12-17T16:59:59Z'))).toBe('2026-12-17');
  });
});

describe('toJakartaMonthFolder', () => {
  it('uses the Jakarta month, not the server-local (UTC) one', () => {
    // 00:30 WIB on 1 Jan 2027 is still 31 Dec 2026 in UTC.
    expect(toJakartaMonthFolder(new Date('2026-12-31T17:30:00Z'))).toBe('2027/01');
    expect(toJakartaMonthFolder(new Date('2026-12-31T16:59:59Z'))).toBe('2026/12');
  });
});
