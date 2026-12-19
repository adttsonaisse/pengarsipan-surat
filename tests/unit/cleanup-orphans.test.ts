import { describe, it, expect, vi } from 'vitest';
import { fileAssets, users } from '@/db/schema';
import { createTestDb } from '../support/test-db';
import {
  buildStalePendingCondition,
  cleanupOrphanedUploads,
  type CleanupDeps,
  type StoredObject,
} from '@/lib/upload/cleanup-orphans';

const NOW = new Date('2026-12-17T12:00:00Z');

function makeDeps(
  rows: Array<{ id: string; storageKey: string }>,
  over: Partial<CleanupDeps> = {},
  storage = { delete: vi.fn<(key: string) => Promise<void>>(async () => {}) }
) {
  const deps = {
    now: () => NOW,
    findStalePending: vi.fn(async () => rows),
    deleteStalePending: vi.fn(
      async (id: string): Promise<StoredObject | null> => {
        const row = rows.find((r) => r.id === id);
        return row ? { storageKey: row.storageKey, storageDriver: 'LOCAL' } : null;
      }
    ),
    markOrphaned: vi.fn(async () => {}),
    getStorage: vi.fn(() => storage),
    ...over,
  };
  return { deps: deps as typeof deps & CleanupDeps, storage };
}

describe('buildStalePendingCondition', () => {
  it('matches only PENDING rows uploaded before the cutoff (real SQLite)', async () => {
    const ctx = await createTestDb();
    try {
      const [user] = await ctx.db
        .insert(users)
        .values({
          fullName: 'U',
          email: 'u@example.test',
          passwordHash: 'x',
          jobTitle: 'j',
          role: 'ADMIN',
        })
        .returning();
      const cutoff = new Date('2026-12-16T12:00:00Z');
      const base = {
        originalFilename: 'a.pdf',
        mimeType: 'application/pdf',
        originalSizeBytes: 1,
        storedSizeBytes: 1,
        storageDriver: 'LOCAL' as const,
        uploadedBy: user.id,
      };
      const mk = (key: string, status: 'PENDING' | 'ATTACHED' | 'ORPHANED', at: Date) =>
        ctx.db.insert(fileAssets).values({
          ...base,
          storageKey: key,
          storagePath: key,
          status,
          uploadedAt: at,
        });
      await mk('old-pending', 'PENDING', new Date(cutoff.getTime() - 1000));
      await mk('new-pending', 'PENDING', new Date(cutoff.getTime() + 1000));
      await mk('old-attached', 'ATTACHED', new Date(cutoff.getTime() - 1000));
      await mk('old-orphaned', 'ORPHANED', new Date(cutoff.getTime() - 1000));

      const rows = await ctx.db
        .select({ key: fileAssets.storageKey })
        .from(fileAssets)
        .where(buildStalePendingCondition(cutoff));
      expect(rows.map((r) => r.key)).toEqual(['old-pending']);
    } finally {
      await ctx.cleanup();
    }
  });
});

describe('cleanupOrphanedUploads', () => {
  it('deletes the row first, then the storage object', async () => {
    const order: string[] = [];
    const { deps, storage } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        order.push('row');
        return { storageKey: 'k/a', storageDriver: 'LOCAL' as const };
      }),
    });
    storage.delete.mockImplementation(async () => {
      order.push('storage');
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 1 });
    expect(deps.deleteStalePending).toHaveBeenCalledWith('a', new Date('2026-12-16T12:00:00Z'));
    expect(storage.delete).toHaveBeenCalledWith('k/a');
    expect(order).toEqual(['row', 'storage']);
  });

  it('passes cutoff = now - maxAgeHours to the finder', async () => {
    const { deps, storage } = makeDeps([]);
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.findStalePending).toHaveBeenCalledWith(new Date('2026-12-16T12:00:00Z'));
    expect(storage.delete).not.toHaveBeenCalled();
  });

  it('skips (no storage call, not counted) when the row is no longer stale PENDING', async () => {
    const { deps, storage } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => null),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(storage.delete).not.toHaveBeenCalled();
    expect(deps.markOrphaned).not.toHaveBeenCalled();
  });

  it('storage failure after the row delete: counted, logged with key, not thrown, continues', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, storage } = makeDeps(
      [
        { id: 'a', storageKey: 'k/a' },
        { id: 'b', storageKey: 'k/b' },
      ],
      {},
      {
        delete: vi.fn(async (k: string) => {
          if (k === 'k/a') throw new Error('boom');
        }),
      }
    );
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 2 });
    expect(storage.delete).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.some((c) => String(c[0]).includes('k/a'))).toBe(true);
    expect(deps.markOrphaned).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('non-FK delete error: not counted, no storage call, not marked', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps, storage } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        throw new Error('connection reset');
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(storage.delete).not.toHaveBeenCalled();
    expect(deps.markOrphaned).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('FK violation: marks ORPHANED, does not count, no storage call', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fk = Object.assign(new Error('fk'), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });
    const { deps, storage } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        throw fk;
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.markOrphaned).toHaveBeenCalledWith('a');
    expect(storage.delete).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('cleanupOrphanedUploads (real SQLite)', () => {
  it('deletes only stale PENDING rows and removes their storage objects', async () => {
    const ctx = await createTestDb();
    try {
      const [user] = await ctx.db
        .insert(users)
        .values({ fullName: 'U', email: 'u@example.test', passwordHash: 'x', jobTitle: 'j', role: 'ADMIN' })
        .returning();
      const mk = (key: string, status: 'PENDING' | 'ATTACHED', at: Date) =>
        ctx.db.insert(fileAssets).values({
          originalFilename: 'a.pdf',
          mimeType: 'application/pdf',
          originalSizeBytes: 1,
          storedSizeBytes: 1,
          storageDriver: 'LOCAL',
          uploadedBy: user.id,
          storageKey: key,
          storagePath: key,
          status,
          uploadedAt: at,
        });
      const old = new Date(NOW.getTime() - 48 * 3600_000);
      await mk('old-pending', 'PENDING', old);
      await mk('old-attached', 'ATTACHED', old);
      await mk('fresh-pending', 'PENDING', NOW);
      const storage = { delete: vi.fn(async () => {}) };
      expect(await cleanupOrphanedUploads(24, { db: ctx.db, getStorage: () => storage, now: () => NOW })).toEqual({
        deletedCount: 1,
      });
      expect(storage.delete).toHaveBeenCalledTimes(1);
      expect(storage.delete).toHaveBeenCalledWith('old-pending');
      const left = await ctx.db.select({ k: fileAssets.storageKey }).from(fileAssets);
      expect(left.map((r) => r.k).sort()).toEqual(['fresh-pending', 'old-attached']);
    } finally {
      await ctx.cleanup();
    }
  });

  it("deletes each object through its own row's driver, whatever STORAGE_DRIVER is now", async () => {
    vi.stubEnv('STORAGE_DRIVER', 'local');
    const ctx = await createTestDb();
    try {
      const [user] = await ctx.db
        .insert(users)
        .values({ fullName: 'U', email: 'u@example.test', passwordHash: 'x', jobTitle: 'j', role: 'ADMIN' })
        .returning();
      for (const storageDriver of ['GDRIVE', 'LOCAL'] as const) {
        await ctx.db.insert(fileAssets).values({
          originalFilename: 'a.pdf',
          mimeType: 'application/pdf',
          originalSizeBytes: 1,
          storedSizeBytes: 1,
          storageDriver,
          uploadedBy: user.id,
          storageKey: `${storageDriver}-key`,
          storagePath: 'p',
          uploadedAt: new Date(NOW.getTime() - 48 * 3600_000),
        });
      }
      const calls: string[] = [];
      const result = await cleanupOrphanedUploads(24, {
        db: ctx.db,
        now: () => NOW,
        getStorage: (driver) => ({
          delete: async (key) => {
            calls.push(`${driver}:${key}`);
          },
        }),
      });
      expect(result).toEqual({ deletedCount: 2 });
      expect(calls.sort()).toEqual(['GDRIVE:GDRIVE-key', 'LOCAL:LOCAL-key']);
    } finally {
      vi.unstubAllEnvs();
      await ctx.cleanup();
    }
  });
});
