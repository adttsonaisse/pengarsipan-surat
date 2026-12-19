import { and, eq, lt } from 'drizzle-orm';
import { db } from '@/db';
import { backupJobs } from '@/db/schema';

/** pg_dump has a 120s timeout, so a BERJALAN row older than this cannot belong to a live process. */
export const STALE_BACKUP_JOB_AGE_MS = 60 * 60 * 1000;
export const STALE_BACKUP_JOB_MESSAGE =
  'Proses backup terhenti (worker dimulai ulang)';

export function isStaleRunningJob(
  job: { status: string; startedAt: Date },
  now: Date = new Date()
): boolean {
  return (
    job.status === 'BERJALAN' &&
    now.getTime() - job.startedAt.getTime() > STALE_BACKUP_JOB_AGE_MS
  );
}

/** Marks BERJALAN rows older than 1h as GAGAL. Returns how many rows were swept. */
export async function sweepStaleBackupJobs(
  now: Date = new Date()
): Promise<number> {
  const cutoff = new Date(now.getTime() - STALE_BACKUP_JOB_AGE_MS);
  const rows = await db
    .update(backupJobs)
    .set({
      status: 'GAGAL',
      errorMessage: STALE_BACKUP_JOB_MESSAGE,
      finishedAt: now,
    })
    .where(and(eq(backupJobs.status, 'BERJALAN'), lt(backupJobs.startedAt, cutoff)))
    .returning({ id: backupJobs.id });
  return rows.length;
}
