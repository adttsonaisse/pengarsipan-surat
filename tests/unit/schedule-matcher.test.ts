import { describe, it, expect } from 'vitest';
import { getLastDueInstant, shouldTriggerAutoBackup } from '@/lib/backup/schedule-matcher';

type Input = Parameters<typeof shouldTriggerAutoBackup>[0];

function base(over: Partial<Input>): Input {
  return {
    enabled: true,
    frequency: 'DAILY',
    backupTime: '02:00',
    now: new Date('2026-12-17T02:00:15+07:00'),
    lastSuccessOrRunningAt: null,
    ...over,
  };
}

describe('shouldTriggerAutoBackup', () => {
  it('triggers DAILY at configured HH:MM when not already run today', () => {
    expect(
      shouldTriggerAutoBackup(
        base({ lastSuccessOrRunningAt: new Date('2026-12-16T02:00:05+07:00') })
      )
    ).toBe(true);
  });

  it('does not double-trigger within the same day (Review Focus #4)', () => {
    expect(
      shouldTriggerAutoBackup(
        base({
          now: new Date('2026-12-17T02:00:45+07:00'),
          lastSuccessOrRunningAt: new Date('2026-12-17T02:00:02+07:00'),
        })
      )
    ).toBe(false);
  });

  it('never triggers when autoBackupEnabled is false', () => {
    expect(shouldTriggerAutoBackup(base({ enabled: false }))).toBe(false);
  });

  it('DAILY 05:00 at 02:00 WIB: already ran for the latest occurrence -> false', () => {
    const now = new Date('2026-12-18T02:00:00+07:00');
    expect(
      shouldTriggerAutoBackup(
        base({
          backupTime: '05:00',
          now,
          lastSuccessOrRunningAt: new Date('2026-12-17T05:00:30+07:00'),
        })
      )
    ).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        base({
          backupTime: '05:00',
          now,
          lastSuccessOrRunningAt: new Date('2026-12-16T05:00:30+07:00'),
        })
      )
    ).toBe(true);
    expect(
      shouldTriggerAutoBackup(base({ backupTime: '05:00', now }))
    ).toBe(true);
  });

  it('DAILY 02:00 at 02:05: yesterday late run -> true; today run -> false', () => {
    const now = new Date('2026-12-18T02:05:00+07:00');
    expect(
      shouldTriggerAutoBackup(
        base({
          now,
          lastSuccessOrRunningAt: new Date('2026-12-17T02:10:00+07:00'),
        })
      )
    ).toBe(true);
    expect(
      shouldTriggerAutoBackup(
        base({
          now,
          lastSuccessOrRunningAt: new Date('2026-12-18T02:00:30+07:00'),
        })
      )
    ).toBe(false);
  });

  it('WEEKLY uses the previous Sunday occurrence', () => {
    const wed = new Date('2026-12-23T02:00:00+07:00'); // Sunday was 12-20
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'WEEKLY',
          now: wed,
          lastSuccessOrRunningAt: new Date('2026-12-20T02:00:30+07:00'),
        })
      )
    ).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'WEEKLY',
          now: wed,
          lastSuccessOrRunningAt: new Date('2026-12-15T02:00:30+07:00'),
        })
      )
    ).toBe(true);
  });

  it('MONTHLY uses the latest day-1 occurrence', () => {
    const dec18 = new Date('2026-12-18T02:00:00+07:00');
    const m = (over: Partial<Input>) => base({ frequency: 'MONTHLY', ...over });
    expect(
      shouldTriggerAutoBackup(
        m({ now: dec18, lastSuccessOrRunningAt: new Date('2026-12-01T02:01:00+07:00') })
      )
    ).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        m({ now: dec18, lastSuccessOrRunningAt: new Date('2026-11-01T02:01:00+07:00') })
      )
    ).toBe(true);
    // Dec 1 01:00 is before the 02:00 occurrence, so Nov 1 is still the latest one
    expect(
      shouldTriggerAutoBackup(
        m({
          now: new Date('2026-12-01T01:00:00+07:00'),
          lastSuccessOrRunningAt: new Date('2026-11-01T02:01:00+07:00'),
        })
      )
    ).toBe(false);
  });

  it('compares calendar days in local timezone, not UTC', () => {
    // 2026-12-17T00:30+07:00 = 2026-12-16T17:30Z; last = 2026-12-16T16:59Z (same UTC day)
    expect(
      shouldTriggerAutoBackup(
        base({
          backupTime: '00:30',
          now: new Date('2026-12-17T00:30:05+07:00'),
          lastSuccessOrRunningAt: new Date('2026-12-16T23:59:00+07:00'),
        })
      )
    ).toBe(true);
  });
});

describe('getLastDueInstant', () => {
  it('DAILY 05:00 at 02:10 WIB -> previous day 05:00 WIB', () => {
    expect(
      getLastDueInstant('DAILY', '05:00', new Date('2026-12-18T02:10:00+07:00'), 'Asia/Jakarta').toISOString()
    ).toBe(new Date('2026-12-17T05:00:00+07:00').toISOString());
  });
  it('DAILY at exactly backupTime -> now', () => {
    const now = new Date('2026-12-18T02:00:00+07:00');
    expect(getLastDueInstant('DAILY', '02:00', now, 'Asia/Jakarta').getTime()).toBe(now.getTime());
  });
  it('WEEKLY on Sunday after backupTime -> today; before -> previous Sunday', () => {
    expect(
      getLastDueInstant('WEEKLY', '02:00', new Date('2026-12-20T03:00:00+07:00'), 'Asia/Jakarta').toISOString()
    ).toBe(new Date('2026-12-20T02:00:00+07:00').toISOString());
    expect(
      getLastDueInstant('WEEKLY', '02:00', new Date('2026-12-20T01:00:00+07:00'), 'Asia/Jakarta').toISOString()
    ).toBe(new Date('2026-12-13T02:00:00+07:00').toISOString());
  });
  it('MONTHLY rolls to previous month before day-1 backupTime, across year end', () => {
    expect(
      getLastDueInstant('MONTHLY', '02:00', new Date('2027-01-01T01:00:00+07:00'), 'Asia/Jakarta').toISOString()
    ).toBe(new Date('2026-12-01T02:00:00+07:00').toISOString());
  });
});
