import { describe, it, expect, vi } from 'vitest';
import { fileAssets, users } from '@/db/schema';
import { createTestDb } from '../support/test-db';
import {
  buildStalePendingCondition,
  cleanupOrphanedUploads,
  type CleanupDeps,
  type StaleAssetRow,
} from '@/lib/upload/cleanup-orphans';

const NOW = new Date('2026-12-17T12:00:00Z');

function makeDeps(
  rows: StaleAssetRow[],
  over: Partial<CleanupDeps> = {}
) {
  const deps = {
    now: () => NOW,
    findStalePending: vi.fn(async () => rows),
    deleteStalePending: vi.fn(
      async (id: string) => rows.find((r) => r.id === id)?.storageKey ?? null
    ),
    markOrphaned: vi.fn(async () => {}),
    storage: { delete: vi.fn(async () => {}) },
    ...over,
  };
  return { deps: deps as typeof deps & CleanupDeps };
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
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        order.push('row');
        return 'k/a';
      }),
      storage: {
        delete: vi.fn(async () => {
          order.push('storage');
        }),
      },
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 1 });
    expect(deps.deleteStalePending).toHaveBeenCalledWith('a', new Date('2026-12-16T12:00:00Z'));
    expect(deps.storage.delete).toHaveBeenCalledWith('k/a');
    expect(order).toEqual(['row', 'storage']);
  });

  it('passes cutoff = now - maxAgeHours to the finder', async () => {
    const { deps } = makeDeps([]);
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.findStalePending).toHaveBeenCalledWith(new Date('2026-12-16T12:00:00Z'));
    expect(deps.storage.delete).not.toHaveBeenCalled();
  });

  it('skips (no storage call, not counted) when the row is no longer stale PENDING', async () => {
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => null),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.storage.delete).not.toHaveBeenCalled();
    expect(deps.markOrphaned).not.toHaveBeenCalled();
  });

  it('storage failure after the row delete: counted, logged with key, not thrown, continues', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps } = makeDeps(
      [
        { id: 'a', storageKey: 'k/a' },
        { id: 'b', storageKey: 'k/b' },
      ],
      {
        storage: {
          delete: vi.fn(async (k: string) => {
            if (k === 'k/a') throw new Error('boom');
          }),
        },
      }
    );
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 2 });
    expect(deps.storage.delete).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.some((c) => String(c[0]).includes('k/a'))).toBe(true);
    expect(deps.markOrphaned).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('non-FK delete error: not counted, no storage call, not marked', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        throw new Error('connection reset');
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.storage.delete).not.toHaveBeenCalled();
    expect(deps.markOrphaned).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('FK violation: marks ORPHANED, does not count, no storage call', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fk = Object.assign(new Error('fk'), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteStalePending: vi.fn(async () => {
        throw fk;
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.markOrphaned).toHaveBeenCalledWith('a');
    expect(deps.storage.delete).not.toHaveBeenCalled();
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
      expect(await cleanupOrphanedUploads(24, { db: ctx.db, storage, now: () => NOW })).toEqual({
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
});
