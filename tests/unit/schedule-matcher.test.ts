import { describe, it, expect } from 'vitest';
import { shouldTriggerAutoBackup } from '@/lib/backup/schedule-matcher';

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

  it('catches up after the configured time when no run happened today', () => {
    expect(
      shouldTriggerAutoBackup(
        base({
          now: new Date('2026-12-17T03:10:00+07:00'),
          lastSuccessOrRunningAt: new Date('2026-12-16T02:00:05+07:00'),
        })
      )
    ).toBe(true);
  });

  it('does not trigger before the configured time', () => {
    expect(
      shouldTriggerAutoBackup(
        base({ now: new Date('2026-12-17T01:59:59+07:00') })
      )
    ).toBe(false);
  });

  it('does not trigger again on the same local day after a catch-up run', () => {
    const first = new Date('2026-12-17T03:10:00+07:00');
    expect(shouldTriggerAutoBackup(base({ now: first }))).toBe(true);
    expect(
      shouldTriggerAutoBackup(
        base({
          now: new Date('2026-12-17T04:10:00+07:00'),
          lastSuccessOrRunningAt: first,
        })
      )
    ).toBe(false);
  });

  it('WEEKLY triggers only on Sunday', () => {
    // 2026-12-17 is Thursday, 2026-12-20 is Sunday
    expect(shouldTriggerAutoBackup(base({ frequency: 'WEEKLY' }))).toBe(false);
    // Monday, well past backupTime
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'WEEKLY',
          now: new Date('2026-12-21T09:00:00+07:00'),
        })
      )
    ).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'WEEKLY',
          now: new Date('2026-12-20T02:00:10+07:00'),
        })
      )
    ).toBe(true);
  });

  it('MONTHLY triggers only on day 1', () => {
    expect(shouldTriggerAutoBackup(base({ frequency: 'MONTHLY' }))).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'MONTHLY',
          now: new Date('2026-12-02T02:00:10+07:00'),
        })
      )
    ).toBe(false);
    expect(
      shouldTriggerAutoBackup(
        base({
          frequency: 'MONTHLY',
          now: new Date('2027-01-01T02:00:10+07:00'),
        })
      )
    ).toBe(true);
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
