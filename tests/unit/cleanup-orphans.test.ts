import { describe, it, expect, vi } from 'vitest';
import { fileAssets, users } from '@/db/schema';
import { createTestDb } from '../support/test-db';
import {
  buildStalePendingCondition,
  cleanupOrphanedUploads,
  type CleanupDeps,
  type RowTx,
  type StaleAssetRow,
} from '@/lib/upload/cleanup-orphans';

const NOW = new Date('2026-12-17T12:00:00Z');

function makeDeps(
  rows: StaleAssetRow[],
  over: Partial<CleanupDeps> = {},
  txOver: Partial<RowTx> = {}
) {
  const tx = {
    lockStalePending: vi.fn(async (id: string) =>
      rows.find((r) => r.id === id) ?? null
    ),
    deleteGuarded: vi.fn(async () => true),
    ...txOver,
  };
  const deps = {
    now: () => NOW,
    findStalePending: vi.fn(async () => rows),
    withRowTx: vi.fn(async (fn: (t: RowTx) => Promise<unknown>) => fn(tx)),
    markOrphaned: vi.fn(async () => {}),
    storage: { delete: vi.fn(async () => {}) },
    ...over,
  };
  return { deps: deps as typeof deps & CleanupDeps, tx };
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
  it('locks, deletes storage object, then row for stale PENDING', async () => {
    const { deps, tx } = makeDeps([{ id: 'a', storageKey: 'k/a' }]);
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 1 });
    expect(tx.lockStalePending).toHaveBeenCalledWith('a', new Date('2026-12-16T12:00:00Z'));
    expect(deps.storage.delete).toHaveBeenCalledWith('k/a');
    expect(tx.deleteGuarded).toHaveBeenCalledWith('a');
  });

  it('passes cutoff = now - maxAgeHours to the finder', async () => {
    const { deps } = makeDeps([]);
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.findStalePending).toHaveBeenCalledWith(new Date('2026-12-16T12:00:00Z'));
    expect(deps.storage.delete).not.toHaveBeenCalled();
  });

  it('skips with no storage call when the row is no longer stale PENDING', async () => {
    const { deps, tx } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {}, {
      lockStalePending: vi.fn(async () => null),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.storage.delete).not.toHaveBeenCalled();
    expect(tx.deleteGuarded).not.toHaveBeenCalled();
    expect(deps.markOrphaned).not.toHaveBeenCalled();
  });

  it('storage throws: no row delete, not counted, not marked, continues', async () => {
    const { deps, tx } = makeDeps(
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
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 1 });
    expect(tx.deleteGuarded).toHaveBeenCalledTimes(1);
    expect(tx.deleteGuarded).toHaveBeenCalledWith('b');
    expect(deps.markOrphaned).not.toHaveBeenCalled();
  });

  it('non-FK delete error: not counted, not marked (tx rolls back)', async () => {
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {}, {
      deleteGuarded: vi.fn(async () => {
        throw new Error('connection reset');
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.markOrphaned).not.toHaveBeenCalled();
  });

  it('FK violation: marks ORPHANED (guarded dep) and does not count', async () => {
    const fk = Object.assign(new Error('fk'), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {}, {
      deleteGuarded: vi.fn(async () => {
        throw fk;
      }),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
    expect(deps.markOrphaned).toHaveBeenCalledWith('a');
  });

  it('guarded delete removing 0 rows is not counted', async () => {
    const { deps } = makeDeps([{ id: 'a', storageKey: 'k/a' }], {}, {
      deleteGuarded: vi.fn(async () => false),
    });
    expect(await cleanupOrphanedUploads(24, deps)).toEqual({ deletedCount: 0 });
  });
});
