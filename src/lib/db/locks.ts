import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '@/db';
import { jobLocks } from '@/db/schema';

export const LOCK_TTL_MS = 15 * 60_000;

export type JobLockName = 'backup';

/**
 * Atomically takes the named lock. Returns a token, or null when an unexpired holder exists.
 * An expired lock (crashed holder) is taken over in the same statement.
 */
export async function acquireJobLock(
  db: Database,
  name: JobLockName,
  ttlMs: number = LOCK_TTL_MS
): Promise<string | null> {
  const token = crypto.randomUUID();
  const nowMs = Date.now();
  const rows = await db.all<{ token: string }>(sql`
    INSERT INTO job_locks (name, token, acquired_at, expires_at)
    VALUES (${name}, ${token}, ${nowMs}, ${nowMs + ttlMs})
    ON CONFLICT(name) DO UPDATE SET
      token = excluded.token,
      acquired_at = excluded.acquired_at,
      expires_at = excluded.expires_at
    WHERE job_locks.expires_at < ${nowMs}
    RETURNING token
  `);
  return rows.length > 0 && rows[0].token === token ? token : null;
}

/** Releases the lock only if `token` still owns it. */
export async function releaseJobLock(
  db: Database,
  name: JobLockName,
  token: string
): Promise<void> {
  await db
    .delete(jobLocks)
    .where(and(eq(jobLocks.name, name), eq(jobLocks.token, token)));
}
