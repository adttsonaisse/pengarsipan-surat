import { connection } from 'next/server';
import { cronUnauthorized, isAuthorizedCronRequest } from '@/lib/cron/auth';
import { sweepTransitBlobs } from '@/lib/upload/sweep-transit-blobs';
import { cleanupOrphanedUploads } from '@/lib/upload/cleanup-orphans';

export const maxDuration = 300;

export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!isAuthorizedCronRequest(request)) {
    return cronUnauthorized();
  }
  try {
    const { deletedCount } = await cleanupOrphanedUploads(24);
    const { blobsSwept } = await sweepTransitBlobs();
    return Response.json({ deletedCount, blobsSwept });
  } catch (error) {
    console.error(
      '[cron/cleanup-orphans] failed',
      error instanceof Error ? error.message : 'unknown error'
    );
    return Response.json({ error: 'Cron job failed' }, { status: 500 });
  }
}
