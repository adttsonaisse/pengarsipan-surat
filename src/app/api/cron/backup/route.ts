import { connection } from 'next/server';
import { BackupInProgressError } from '@/lib/backup/errors';
import { runAutoBackupTick } from '@/lib/backup/auto-backup-tick';
import { sweepStaleBackupJobs } from '@/lib/backup/stale-jobs';
import { cronUnauthorized, isAuthorizedCronRequest } from '@/lib/cron/auth';

export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!isAuthorizedCronRequest(request)) {
    return cronUnauthorized();
  }

  let swept = 0;
  try {
    swept = await sweepStaleBackupJobs();
    const triggered = await runAutoBackupTick(new Date());
    return Response.json({ swept, triggered });
  } catch (error) {
    if (error instanceof BackupInProgressError) {
      // Another run holds the lock: nothing to do. 200 so Vercel doesn't flag the cron as failed.
      return Response.json({ swept, triggered: false, skipped: 'locked' });
    }
    console.error(
      '[cron/backup] failed',
      error instanceof Error ? error.message : 'unknown error'
    );
    return Response.json({ error: 'Cron job failed' }, { status: 500 });
  }
}
