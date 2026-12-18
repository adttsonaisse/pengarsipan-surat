import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, it, expect, vi } from 'vitest';
import {
  buildStalePendingCondition,
  cleanupOrphanedUploads,
  type CleanupDeps,
  type StaleAssetRow,
} from '@/lib/upload/cleanup-orphans';

const NOW = new Date('2026-12-17T12:00:00Z');

function makeDeps(rows: StaleAssetRow[], over: Partial<CleanupDeps> = {}) {
  const deps = {
    now: () => NOW,
    findStalePending: vi.fn(async () => rows),
    deleteRow: vi.fn(async () => {}),
    claimRow: vi.fn(async () => true),
    releaseClaim: vi.fn(async () => {}),
    storage: { delete: vi.fn(async () => {}) },
    ...over,
  };
  return deps as typeof deps & CleanupDeps;
}

describe('buildStalePendingCondition', () => {
  it('binds PENDING to status and the cutoff to uploaded_at', () => {
    const cutoff = new Date('2026-12-16T12:00:00Z');
    const q = new PgDialect().sqlToQuery(buildStalePendingCondition(cutoff));
    expect(q.sql).toMatch(/"status" = \$1/);
    expect(q.sql).toMatch(/"uploaded_at" < \$2/);
    expect(q.params[0]).toBe('PENDING');
    const date = q.params[1];
    expect(new Date(date as string | Date).getTime()).toBe(cutoff.getTime());
    expect(q.params).toHaveLength(2);
  });
});

describe('cleanupOrphanedUploads', () => {
  it('claims, deletes storage object, then row for stale PENDING', async () => {
    const deps = makeDeps([{ id: 'a', storageKey: 'k/a' }]);
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 1 });
    expect(deps.claimRow).toHaveBeenCalledWith('a');
    expect(deps.storage.delete).toHaveBeenCalledWith('k/a');
    expect(deps.deleteRow).toHaveBeenCalledWith('a');
  });

  it('passes cutoff = now - maxAgeHours to the finder (recent kept)', async () => {
    const deps = makeDeps([]);
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 0 });
    expect(deps.findStalePending).toHaveBeenCalledWith(
      new Date('2026-12-16T12:00:00Z')
    );
    expect(deps.storage.delete).not.toHaveBeenCalled();
  });

  it('skips rows no longer PENDING at claim time (attached mid-run)', async () => {
    const deps = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      claimRow: vi.fn(async () => false),
    });
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 0 });
    expect(deps.storage.delete).not.toHaveBeenCalled();
    expect(deps.deleteRow).not.toHaveBeenCalled();
    expect(deps.releaseClaim).not.toHaveBeenCalled();
  });

  it('releases the claim when storage delete throws and continues', async () => {
    const deps = makeDeps(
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
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 1 });
    expect(deps.releaseClaim).toHaveBeenCalledWith('a');
    expect(deps.deleteRow).toHaveBeenCalledTimes(1);
    expect(deps.deleteRow).toHaveBeenCalledWith('b');
  });

  it('leaves row ORPHANED (no status overwrite) on FK violation', async () => {
    const fk = Object.assign(new Error('fk'), { code: '23503' });
    const deps = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteRow: vi.fn(async () => {
        throw fk;
      }),
    });
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 0 });
    expect(deps.releaseClaim).not.toHaveBeenCalled();
  });
});
