import { isPdfCompressionEnabled } from '@/lib/upload/compress-pdf';

export type UploadTransport = 'blob' | 'multipart';

export type UploadClientConfig = {
  uploadTransport: UploadTransport;
  pdfCompressionEnabled: boolean;
};

/** Transit blobs live under `uploads/<userId>/`; the sweep cron targets the `uploads/` prefix. */
export const TRANSIT_PREFIX = 'uploads/';

export function transitPrefixFor(userId: string): string {
  return `${TRANSIT_PREFIX}${userId}/`;
}

export function getUploadTransport(): UploadTransport {
  return process.env.UPLOAD_TRANSPORT === 'blob' ? 'blob' : 'multipart';
}

/**
 * Parses the store id from `BLOB_READ_WRITE_TOKEN` (`vercel_blob_rw_<storeId>_<secret>`), lowercased.
 * Returns null when the token is missing or malformed.
 */
export function getBlobStoreId(
  token: string | undefined = process.env.BLOB_READ_WRITE_TOKEN
): string | null {
  const match = /^vercel_blob_rw_([a-z0-9]+)_/i.exec(token?.trim() ?? '');
  return match?.[1] ? match[1].toLowerCase() : null;
}

/** Server-derived upload settings handed to client components (never re-derived from env there). */
export function getUploadClientConfig(): UploadClientConfig {
  return {
    uploadTransport: getUploadTransport(),
    pdfCompressionEnabled: isPdfCompressionEnabled(),
  };
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Name the client builds: `<uuid>.<pdf|jpg>` (checked when issuing the token). */
export const TRANSIT_NAME_PATTERN = new RegExp(`^${UUID}\\.(pdf|jpg)$`);

/** Name after Blob's `addRandomSuffix` (`<uuid>-<random>.<ext>`), checked at ingest. */
export const TRANSIT_STORED_NAME_PATTERN = new RegExp(
  `^${UUID}(?:-[A-Za-z0-9]+)?\\.(pdf|jpg)$`
);
