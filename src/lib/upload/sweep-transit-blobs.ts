import { del, list } from '@vercel/blob';
import { TRANSIT_PREFIX } from '@/lib/upload/config';

const DEFAULT_MAX_AGE_MS = 2 * 60 * 60 * 1000;

/**
 * Deletes abandoned transit blobs (`uploads/…`) older than maxAgeMs. No-op without a Blob token.
 * Failures are logged, never thrown.
 */
export async function sweepTransitBlobs(
  now: Date = new Date(),
  maxAgeMs: number = DEFAULT_MAX_AGE_MS
): Promise<{ blobsSwept: number }> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return { blobsSwept: 0 };
  }

  const cutoff = now.getTime() - maxAgeMs;
  let swept = 0;
  try {
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: TRANSIT_PREFIX, cursor });
      const stale = page.blobs
        .filter((blob) => new Date(blob.uploadedAt).getTime() < cutoff)
        .map((blob) => blob.url);
      if (stale.length > 0) {
        // A failing delete must not stop pagination; the next run retries these blobs.
        try {
          await del(stale);
          swept += stale.length;
        } catch (error) {
          console.error(
            '[cleanup] transit blob delete failed',
            error instanceof Error ? error.message : 'unknown error'
          );
        }
      }
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch (error) {
    console.error(
      '[cleanup] transit blob sweep failed',
      error instanceof Error ? error.message : 'unknown error'
    );
  }
  return { blobsSwept: swept };
}
