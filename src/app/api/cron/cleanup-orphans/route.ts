import { connection } from 'next/server';
import { cronUnauthorized, isAuthorizedCronRequest } from '@/lib/cron/auth';
import { sweepTransitBlobs } from '@/lib/upload/sweep-transit-blobs';
import { cleanupOrphanedUploads } from '@/lib/upload/cleanup-orphans';

export const maxDuration = 300;

function logFailure(step: string, error: unknown): void {
  console.error(
    `[cron/cleanup-orphans] ${step} failed`,
    error instanceof Error ? error.message : 'unknown error'
  );
}

/**
 * The two sweeps are independent: a failure in one must not skip the other. The route answers
 * 200 with a per-step `errors` list when only one step fails (the failure is logged), and 500
 * only when both fail.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!isAuthorizedCronRequest(request)) {
    return cronUnauthorized();
  }

  const errors: string[] = [];
  let deletedCount = 0;
  let blobsSwept = 0;

  try {
    ({ deletedCount } = await cleanupOrphanedUploads(24));
  } catch (error) {
    logFailure('orphan cleanup', error);
    errors.push('orphan-cleanup');
  }

  try {
    ({ blobsSwept } = await sweepTransitBlobs());
  } catch (error) {
    logFailure('blob sweep', error);
    errors.push('blob-sweep');
  }

  if (errors.length === 2) {
    return Response.json({ error: 'Cron job failed' }, { status: 500 });
  }
  return Response.json(
    errors.length > 0 ? { deletedCount, blobsSwept, errors } : { deletedCount, blobsSwept }
  );
}
