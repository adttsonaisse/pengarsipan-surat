import { and, eq, lt, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { fileAssets } from '@/db/schema';
import { getStorageProvider } from '@/lib/storage';

export type StaleAssetRow = { id: string; storageKey: string };

export type RowTx = {
  /** SELECT ... FOR UPDATE of a row that is still stale PENDING; null if not. */
  lockStalePending: (id: string, cutoff: Date) => Promise<StaleAssetRow | null>;
  /** DELETE guarded by status='PENDING'; true only if a row was removed. */
  deleteGuarded: (id: string) => Promise<boolean>;
};

export type CleanupDeps = {
  now?: () => Date;
  findStalePending?: (cutoff: Date) => Promise<StaleAssetRow[]>;
  /** Runs fn inside a DB transaction (rolls back if fn throws). */
  withRowTx?: <T>(fn: (tx: RowTx) => Promise<T>) => Promise<T>;
  /** UPDATE status='ORPHANED' WHERE id AND status='PENDING' (after rollback). */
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
  const withRowTx =
    deps.withRowTx ??
    (<T>(fn: (tx: RowTx) => Promise<T>) =>
      db.transaction((tx) =>
        fn({
          lockStalePending: async (id, c) => {
            const [row] = await tx
              .select({ id: fileAssets.id, storageKey: fileAssets.storageKey })
              .from(fileAssets)
              .where(
                and(eq(fileAssets.id, id), buildStalePendingCondition(c))
              )
              .for('update');
            return row ?? null;
          },
          deleteGuarded: async (id) => {
            const removed = await tx
              .delete(fileAssets)
              .where(
                and(eq(fileAssets.id, id), eq(fileAssets.status, 'PENDING'))
              )
              .returning({ id: fileAssets.id });
            return removed.length > 0;
          },
        })
      ));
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
  const storage = deps.storage ?? getStorageProvider();

  let deletedCount = 0;
  for (const candidate of rows) {
    try {
      const deleted = await withRowTx(async (tx) => {
        const locked = await tx.lockStalePending(candidate.id, cutoff);
        if (!locked) {
          return false; // attached / removed / no longer stale
        }
        await storage.delete(locked.storageKey);
        return tx.deleteGuarded(locked.id);
      });
      if (deleted) {
        deletedCount += 1;
      }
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
    }
  }
  return { deletedCount };
}
