import { describe, it, expect, vi } from 'vitest';
import { runAutoBackupTick } from '@/lib/backup/auto-backup-tick';

const settings = { enabled: true, frequency: 'DAILY' as const, backupTime: '02:00' };
const now = new Date('2026-12-17T02:00:10+07:00');

describe('runAutoBackupTick', () => {
  it('runs backup when due', async () => {
    const runBackup = vi.fn(async () => {});
    const ran = await runAutoBackupTick(now, {
      loadSettings: async () => settings,
      loadLastOtomatisStartedAt: async () => null,
      runBackup,
    });
    expect(ran).toBe(true);
    expect(runBackup).toHaveBeenCalledOnce();
  });

  it('skips when already run today', async () => {
    const runBackup = vi.fn(async () => {});
    const ran = await runAutoBackupTick(now, {
      loadSettings: async () => settings,
      loadLastOtomatisStartedAt: async () => new Date('2026-12-17T02:00:01+07:00'),
      runBackup,
    });
    expect(ran).toBe(false);
    expect(runBackup).not.toHaveBeenCalled();
  });

  it('skips when settings row is missing', async () => {
    const runBackup = vi.fn(async () => {});
    expect(
      await runAutoBackupTick(now, {
        loadSettings: async () => null,
        runBackup,
      })
    ).toBe(false);
  });
});
