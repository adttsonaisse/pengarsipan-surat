import { describe, it, expect } from 'vitest';
import { isStaleRunningJob } from '@/lib/backup/stale-jobs';

const now = new Date('2026-12-17T10:00:00Z');

describe('isStaleRunningJob', () => {
  it('flags BERJALAN older than 1 hour', () => {
    expect(
      isStaleRunningJob({ status: 'BERJALAN', startedAt: new Date('2026-12-17T08:59:59Z') }, now)
    ).toBe(true);
  });
  it('leaves recent BERJALAN rows alone (manual backup in the web process)', () => {
    expect(
      isStaleRunningJob({ status: 'BERJALAN', startedAt: new Date('2026-12-17T09:30:00Z') }, now)
    ).toBe(false);
    expect(
      isStaleRunningJob({ status: 'BERJALAN', startedAt: new Date('2026-12-17T09:00:00Z') }, now)
    ).toBe(false);
  });
  it('ignores finished rows regardless of age', () => {
    expect(
      isStaleRunningJob({ status: 'BERHASIL', startedAt: new Date('2026-12-01T00:00:00Z') }, now)
    ).toBe(false);
  });
});
