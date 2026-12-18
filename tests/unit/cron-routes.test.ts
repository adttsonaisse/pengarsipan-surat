import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const sweep = vi.fn();
const tick = vi.fn();
const cleanup = vi.fn();
const blobSweep = vi.fn();

vi.mock('@/lib/backup/stale-jobs', () => ({
  sweepStaleBackupJobs: (...a: unknown[]) => sweep(...a),
}));
vi.mock('@/lib/backup/auto-backup-tick', () => ({
  runAutoBackupTick: (...a: unknown[]) => tick(...a),
}));
vi.mock('@/lib/upload/cleanup-orphans', () => ({
  cleanupOrphanedUploads: (...a: unknown[]) => cleanup(...a),
}));
vi.mock('@/lib/upload/sweep-transit-blobs', () => ({
  sweepTransitBlobs: (...a: unknown[]) => blobSweep(...a),
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  connection: async () => {},
}));

import { GET as backupGET } from '@/app/api/cron/backup/route';
import { GET as cleanupGET } from '@/app/api/cron/cleanup-orphans/route';
import { isAuthorizedCronRequest } from '@/lib/cron/auth';
import { BackupInProgressError } from '@/lib/backup/errors';

const req = (auth?: string) =>
  new Request('http://localhost/api/cron/x', {
    headers: auth === undefined ? {} : { authorization: auth },
  });

beforeEach(() => {
  process.env.CRON_SECRET = 'topsecret';
  sweep.mockReset().mockResolvedValue(2);
  tick.mockReset().mockResolvedValue(true);
  cleanup.mockReset().mockResolvedValue({ deletedCount: 3 });
  blobSweep.mockReset().mockResolvedValue({ blobsSwept: 4 });
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe('isAuthorizedCronRequest', () => {
  it('accepts only the exact bearer secret', () => {
    expect(isAuthorizedCronRequest(req('Bearer topsecret'))).toBe(true);
    expect(isAuthorizedCronRequest(req('Bearer wrong'))).toBe(false);
    expect(isAuthorizedCronRequest(req('Bearer topsecret2'))).toBe(false);
    expect(isAuthorizedCronRequest(req('topsecret'))).toBe(false);
    expect(isAuthorizedCronRequest(req())).toBe(false);
  });

  it('is false when CRON_SECRET is unset or empty, even for "Bearer "', () => {
    delete process.env.CRON_SECRET;
    expect(isAuthorizedCronRequest(req('Bearer '))).toBe(false);
    expect(isAuthorizedCronRequest(req('Bearer undefined'))).toBe(false);
    process.env.CRON_SECRET = '';
    expect(isAuthorizedCronRequest(req('Bearer '))).toBe(false);
  });
});

describe('GET /api/cron/backup', () => {
  it.each([[undefined], ['Bearer wrong']])(
    '401 and runs nothing for auth=%s (Review Focus #5)',
    async (auth) => {
      const res = await backupGET(req(auth));
      expect(res.status).toBe(401);
      expect(sweep).not.toHaveBeenCalled();
      expect(tick).not.toHaveBeenCalled();
    }
  );

  it('401 when CRON_SECRET is unset even with "Bearer "', async () => {
    delete process.env.CRON_SECRET;
    const res = await backupGET(req('Bearer '));
    expect(res.status).toBe(401);
    expect(tick).not.toHaveBeenCalled();
  });

  it('sweeps then ticks and returns the shape', async () => {
    const res = await backupGET(req('Bearer topsecret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ swept: 2, triggered: true });
    expect(sweep.mock.invocationCallOrder[0]).toBeLessThan(
      tick.mock.invocationCallOrder[0]
    );
  });

  it('reports a held lock as 200 skipped', async () => {
    tick.mockRejectedValue(new BackupInProgressError());
    const res = await backupGET(req('Bearer topsecret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      swept: 2,
      triggered: false,
      skipped: 'locked',
    });
  });

  it('returns a generic 500 without leaking error details', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    tick.mockRejectedValue(new Error('libsql://secret-host exploded'));
    const res = await backupGET(req('Bearer topsecret'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('secret-host');
    spy.mockRestore();
  });
});

describe('GET /api/cron/cleanup-orphans', () => {
  it('401 and runs nothing without a valid secret', async () => {
    expect((await cleanupGET(req())).status).toBe(401);
    expect((await cleanupGET(req('Bearer wrong'))).status).toBe(401);
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('runs cleanup with 24h and returns deletedCount', async () => {
    const res = await cleanupGET(req('Bearer topsecret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deletedCount: 3, blobsSwept: 4 });
    expect(cleanup).toHaveBeenCalledWith(24);
  });

  it('generic 500 only when both steps fail', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    cleanup.mockRejectedValue(new Error('boom-detail'));
    blobSweep.mockRejectedValue(new Error('blob-boom'));
    const res = await cleanupGET(req('Bearer topsecret'));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('boom-detail');
    spy.mockRestore();
  });

  it('still sweeps blobs when orphan cleanup throws (200 with per-step error flag)', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    cleanup.mockRejectedValue(new Error('boom-detail'));
    const res = await cleanupGET(req('Bearer topsecret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deletedCount: 0,
      blobsSwept: 4,
      errors: ['orphan-cleanup'],
    });
    expect(blobSweep).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('still cleans orphans when the blob sweep throws', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    blobSweep.mockRejectedValue(new Error('blob-boom'));
    const res = await cleanupGET(req('Bearer topsecret'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      deletedCount: 3,
      blobsSwept: 0,
      errors: ['blob-sweep'],
    });
    spy.mockRestore();
  });
});
