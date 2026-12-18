import { and, eq, lt, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { fileAssets } from '@/db/schema';
import { getStorageProvider } from '@/lib/storage';

export type StaleAssetRow = { id: string; storageKey: string };

export type CleanupDeps = {
  now?: () => Date;
  findStalePending?: (cutoff: Date) => Promise<StaleAssetRow[]>;
  deleteRow?: (id: string) => Promise<void>;
  markOrphaned?: (id: string) => Promise<void>;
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
  const deleteRow =
    deps.deleteRow ??
    (async (id: string) => {
      await db.delete(fileAssets).where(eq(fileAssets.id, id));
    });
  const markOrphaned =
    deps.markOrphaned ??
    (async (id: string) => {
      await db
        .update(fileAssets)
        .set({ status: 'ORPHANED' })
        .where(eq(fileAssets.id, id));
    });

  const rows = await findStalePending(cutoff);
  if (rows.length === 0) {
    return { deletedCount: 0 };
  }
  const storage = deps.storage ?? getStorageProvider();

  let deletedCount = 0;
  for (const row of rows) {
    try {
      await storage.delete(row.storageKey);
    } catch (error) {
      console.error(
        `[cleanup-orphans] storage delete failed for ${row.id}; will retry next run`,
        error instanceof Error ? error.message : error
      );
      continue;
    }
    try {
      await deleteRow(row.id);
      deletedCount += 1;
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        try {
          await markOrphaned(row.id);
        } catch (markError) {
          console.error(
            `[cleanup-orphans] failed to mark ${row.id} ORPHANED`,
            markError instanceof Error ? markError.message : markError
          );
        }
      } else {
        console.error(
          `[cleanup-orphans] row delete failed for ${row.id}`,
          error instanceof Error ? error.message : error
        );
      }
    }
  }
  return { deletedCount };
}
