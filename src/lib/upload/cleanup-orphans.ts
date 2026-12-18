import { and, eq, lt, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { fileAssets } from '@/db/schema';
import { getStorageProvider } from '@/lib/storage';

export type StaleAssetRow = { id: string; storageKey: string };

export type CleanupDeps = {
  now?: () => Date;
  findStalePending?: (cutoff: Date) => Promise<StaleAssetRow[]>;
  /** Atomically PENDING -> ORPHANED; true only if this call changed the row. */
  claimRow?: (id: string) => Promise<boolean>;
  /** Undo a claim (ORPHANED -> PENDING) after a storage failure so it retries. */
  releaseClaim?: (id: string) => Promise<void>;
  /** Delete a claimed (ORPHANED) row. */
  deleteRow?: (id: string) => Promise<void>;
  storage?: { delete: (storageKey: string) => Promise<void> };
};

const PG_FOREIGN_KEY_VIOLATION = '23503';

/** Only PENDING rows uploaded before `cutoff`; ATTACHED/ORPHANED are never matched. */
export function buildStalePendingCondition(cutoff: Date): SQL {
  return and(
    eq(fileAssets.status, 'PENDING'),
    lt(fileAssets.uploadedAt, cutoff)
  ) as SQL;
}

function isForeignKeyViolation(error: unknown): boolean {
  const code = (error as { code?: unknown; cause?: { code?: unknown } } | null);
  return (
    code?.code === PG_FOREIGN_KEY_VIOLATION ||
    code?.cause?.code === PG_FOREIGN_KEY_VIOLATION
  );
}

/**
 * Removes PENDING uploads older than `maxAgeHours` (storage object first, then DB row).
 * A storage failure keeps the row so the next run retries it.
 */
export async function cleanupOrphanedUploads(
  maxAgeHours = 24,
  deps: CleanupDeps = {}
): Promise<{ deletedCount: number }> {
  const now = (deps.now ?? (() => new Date()))();
  const cutoff = new Date(now.getTime() - maxAgeHours * 60 * 60 * 1000);

  const findStalePending =
    deps.findStalePending ??
    ((c: Date) =>
      db
        .select({ id: fileAssets.id, storageKey: fileAssets.storageKey })
        .from(fileAssets)
        .where(buildStalePendingCondition(c)));
  const claimRow =
    deps.claimRow ??
    (async (id: string) => {
      const claimed = await db
        .update(fileAssets)
        .set({ status: 'ORPHANED' })
        .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'PENDING')))
        .returning({ id: fileAssets.id });
      return claimed.length > 0;
    });
  const releaseClaim =
    deps.releaseClaim ??
    (async (id: string) => {
      await db
        .update(fileAssets)
        .set({ status: 'PENDING' })
        .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'ORPHANED')));
    });
  const deleteRow =
    deps.deleteRow ??
    (async (id: string) => {
      await db
        .delete(fileAssets)
        .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'ORPHANED')));
    });

  const rows = await findStalePending(cutoff);
  if (rows.length === 0) {
    return { deletedCount: 0 };
  }
  const storage = deps.storage ?? getStorageProvider();

  let deletedCount = 0;
  for (const row of rows) {
    try {
      if (!(await claimRow(row.id))) {
        continue; // attached or otherwise changed since selection
      }
    } catch (error) {
      console.error(
        `[cleanup-orphans] claim failed for ${row.id}`,
        error instanceof Error ? error.message : error
      );
      continue;
    }
    try {
      await storage.delete(row.storageKey);
    } catch (error) {
      console.error(
        `[cleanup-orphans] storage delete failed for ${row.id}; will retry next run`,
        error instanceof Error ? error.message : error
      );
      try {
        await releaseClaim(row.id);
      } catch (releaseError) {
        console.error(
          `[cleanup-orphans] failed to release claim for ${row.id}`,
          releaseError instanceof Error ? releaseError.message : releaseError
        );
      }
      continue;
    }
    try {
      await deleteRow(row.id);
      deletedCount += 1;
    } catch (error) {
      // FK violation: row stays ORPHANED (already claimed); never overwrite status.
      console.error(
        `[cleanup-orphans] row delete failed for ${row.id}` +
          (isForeignKeyViolation(error) ? ' (FK; left ORPHANED)' : ''),
        error instanceof Error ? error.message : error
      );
    }
  }
  return { deletedCount };
}
