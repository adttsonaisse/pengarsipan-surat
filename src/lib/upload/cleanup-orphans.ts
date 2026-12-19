import { and, eq, lt, type SQL } from 'drizzle-orm';
import { db as defaultDb, type Database } from '@/db';
import { fileAssets, type StorageDriver } from '@/db/schema';
import { isForeignKeyConstraintError } from '@/lib/db/errors';
import { withImmediateTx } from '@/lib/db/tx';
import { getStorageProvider } from '@/lib/storage';

export type StoredObject = { storageKey: string; storageDriver: StorageDriver };
export type StaleAssetRow = { id: string };

export type CleanupDeps = {
  db?: Database;
  now?: () => Date;
  findStalePending?: (cutoff: Date) => Promise<StaleAssetRow[]>;
  /**
   * Short immediate transaction: DELETE the row if it is still stale PENDING and return its
   * storage location, or null when it was attached / removed / no longer stale. Must not do network I/O.
   */
  deleteStalePending?: (id: string, cutoff: Date) => Promise<StoredObject | null>;
  /** UPDATE status='ORPHANED' WHERE id AND status='PENDING' (after rollback). */
  markOrphaned?: (id: string) => Promise<void>;
  /** Provider for the driver the object was stored with, which may differ from STORAGE_DRIVER. */
  getStorage?: (driver: StorageDriver) => {
    delete: (storageKey: string) => Promise<void>;
  };
};

/** Only PENDING rows uploaded before `cutoff`; ATTACHED/ORPHANED are never matched. */
export function buildStalePendingCondition(cutoff: Date): SQL {
  return and(
    eq(fileAssets.status, 'PENDING'),
    lt(fileAssets.uploadedAt, cutoff)
  ) as SQL;
}

const isForeignKeyViolation = isForeignKeyConstraintError;

/**
 * Removes PENDING uploads older than `maxAgeHours`. Per orphan: a short DB transaction deletes the
 * row (guarded by status='PENDING'), and only AFTER it commits is the storage object deleted, so no
 * network I/O happens while holding the write lock. If the storage delete fails the row is already
 * gone and the object is leaked (logged with its key) - never a mixed DB/file state.
 */
export async function cleanupOrphanedUploads(
  maxAgeHours = 24,
  deps: CleanupDeps = {}
): Promise<{ deletedCount: number }> {
  const db = deps.db ?? defaultDb;
  const now = (deps.now ?? (() => new Date()))();
  const cutoff = new Date(now.getTime() - maxAgeHours * 60 * 60 * 1000);

  const findStalePending =
    deps.findStalePending ??
    ((c: Date) =>
      db
        .select({ id: fileAssets.id })
        .from(fileAssets)
        .where(buildStalePendingCondition(c)));
  const deleteStalePending =
    deps.deleteStalePending ??
    ((id: string, c: Date) =>
      withImmediateTx(db, async (tx) => {
        const removed = await tx
          .delete(fileAssets)
          .where(and(eq(fileAssets.id, id), buildStalePendingCondition(c)))
          .returning({
            storageKey: fileAssets.storageKey,
            storageDriver: fileAssets.storageDriver,
          });
        return removed[0] ?? null;
      }));
  const markOrphaned =
    deps.markOrphaned ??
    (async (id: string) => {
      await db
        .update(fileAssets)
        .set({ status: 'ORPHANED' })
        .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'PENDING')));
    });

  const rows = await findStalePending(cutoff);
  if (rows.length === 0) {
    return { deletedCount: 0 };
  }
  const getStorage = deps.getStorage ?? getStorageProvider;

  let deletedCount = 0;
  for (const candidate of rows) {
    let removed: StoredObject | null;
    try {
      removed = await deleteStalePending(candidate.id, cutoff);
    } catch (error) {
      const message = error instanceof Error ? error.message : error;
      if (isForeignKeyViolation(error)) {
        console.error(
          `[cleanup-orphans] FK violation for ${candidate.id}; marking ORPHANED`,
          message
        );
        try {
          await markOrphaned(candidate.id);
        } catch (markError) {
          console.error(
            `[cleanup-orphans] failed to mark ${candidate.id} ORPHANED`,
            markError instanceof Error ? markError.message : markError
          );
        }
      } else {
        console.error(
          `[cleanup-orphans] ${candidate.id} failed; rolled back, will retry next run`,
          message
        );
      }
      continue;
    }
    if (removed === null) continue; // attached / removed / no longer stale

    deletedCount += 1;
    try {
      await getStorage(removed.storageDriver).delete(removed.storageKey);
    } catch (error) {
      console.error(
        `[cleanup-orphans] row ${candidate.id} deleted but ${removed.storageDriver} object "${removed.storageKey}" could not be removed (leaked, delete manually)`,
        error instanceof Error ? error.message : error
      );
    }
  }
  return { deletedCount };
}
