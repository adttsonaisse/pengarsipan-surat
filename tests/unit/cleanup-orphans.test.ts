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
    markOrphaned: vi.fn(async () => {}),
    storage: { delete: vi.fn(async () => {}) },
    ...over,
  };
  return deps as typeof deps & CleanupDeps;
}

describe('buildStalePendingCondition', () => {
  it('filters only PENDING rows older than the cutoff', () => {
    const cutoff = new Date('2026-12-16T12:00:00Z');
    const q = new PgDialect().sqlToQuery(buildStalePendingCondition(cutoff));
    expect(q.sql).toContain('"status"');
    expect(q.sql).toContain('"uploaded_at" <');
    expect(q.params).toContain('PENDING');
    expect(q.params).not.toContain('ATTACHED');
    expect(q.params.some((p) => p instanceof Date || typeof p === 'string')).toBe(true);
  });
});

describe('cleanupOrphanedUploads', () => {
  it('deletes storage object then row for stale PENDING', async () => {
    const deps = makeDeps([{ id: 'a', storageKey: 'k/a' }]);
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 1 });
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

  it('keeps the row when storage delete throws and continues with others', async () => {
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
    expect(deps.deleteRow).toHaveBeenCalledTimes(1);
    expect(deps.deleteRow).toHaveBeenCalledWith('b');
  });

  it('marks ORPHANED when row delete hits an FK violation', async () => {
    const fk = Object.assign(new Error('fk'), { code: '23503' });
    const deps = makeDeps([{ id: 'a', storageKey: 'k/a' }], {
      deleteRow: vi.fn(async () => {
        throw fk;
      }),
    });
    const res = await cleanupOrphanedUploads(24, deps);
    expect(res).toEqual({ deletedCount: 0 });
    expect(deps.markOrphaned).toHaveBeenCalledWith('a');
  });
});
