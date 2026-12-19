import { toJakartaMonthFolder } from '@/lib/time/jakarta';
import { del } from '@vercel/blob';
import { eq } from 'drizzle-orm';
import { db } from '@/db';
import { fileAssets, systemSettings } from '@/db/schema';
import {
  getStorageProvider,
  StorageDisconnectedError,
  type StorageProvider,
  type StorageUploadResult,
} from '@/lib/storage';
import {
  compressPdfBuffer,
  isPdfCompressionEnabled,
  PdfCompressionError,
} from '@/lib/upload/compress-pdf';
import {
  getBlobStoreId,
  TRANSIT_STORED_NAME_PATTERN,
  transitPrefixFor,
} from '@/lib/upload/config';
import { validateUploadedFile } from '@/lib/upload/validate';

const DEFAULT_SETTINGS_ID = 'default';
const DEFAULT_MAX_UPLOAD_SIZE_MB = 25;
export const BYTES_PER_MB = 1024 * 1024;
const FETCH_SIZE_MARGIN_BYTES = 1024;
const BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com';

export type UploadFileAsset = {
  id: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
  storagePath: string;
};

export type IngestResult =
  | { ok: true; fileAsset: UploadFileAsset }
  | { ok: false; status: number; error: string; code: string };

export type IngestUploadInput = {
  buffer: Buffer;
  originalFilename: string;
  declaredMime: string;
  actorUserId: string;
  /** Resolved max size; fetched from settings when omitted. */
  maxUploadSizeMb?: number;
};

function fail(status: number, error: string, code: string): IngestResult {
  return { ok: false, status, error, code };
}

export function fileTooLarge(maxUploadSizeMb: number): IngestResult {
  return fail(
    413,
    `Ukuran terlalu besar, maks. ${maxUploadSizeMb} MB`,
    'FILE_TOO_LARGE'
  );
}

/** Month folder in the app timezone (the server runs in UTC on Vercel). */
export function getCurrentMonthSubfolder(now: Date = new Date()): string {
  return toJakartaMonthFolder(now);
}

/**
 * Reads the configured max upload size (MB), falling back to the PRD default.
 */
export async function getMaxUploadSizeMb(): Promise<number> {
  const [settings] = await db
    .select({ maxUploadSizeMb: systemSettings.maxUploadSizeMb })
    .from(systemSettings)
    .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
    .limit(1);

  return settings?.maxUploadSizeMb && settings.maxUploadSizeMb > 0
    ? settings.maxUploadSizeMb
    : DEFAULT_MAX_UPLOAD_SIZE_MB;
}

/**
 * SSRF + ownership guard. Returns the parsed URL (use its normalized `href` for fetch/del) only
 * when it is https, has no userinfo or custom port, the hostname is exactly
 * `<storeId>.public.blob.vercel-storage.com`, and the path is `/uploads/<actorUserId>/<name>`
 * with a single, percent-free segment matching the transit naming.
 */
export function parseAllowedBlobUrl(
  raw: string,
  storeId: string,
  actorUserId: string
): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;
  if (url.hostname.toLowerCase() !== `${storeId.toLowerCase()}${BLOB_HOST_SUFFIX}`) {
    return null;
  }
  if (url.pathname.includes('%')) return null;
  const prefix = `/${transitPrefixFor(actorUserId)}`;
  if (!url.pathname.startsWith(prefix)) return null;
  const name = url.pathname.slice(prefix.length);
  return TRANSIT_STORED_NAME_PATTERN.test(name) ? url : null;
}

export function isAllowedBlobUrl(
  raw: string,
  storeId: string,
  actorUserId: string
): boolean {
  return parseAllowedBlobUrl(raw, storeId, actorUserId) !== null;
}

/**
 * Shared upload pipeline: validate → optional compress → store → insert PENDING file_assets row.
 * No storage I/O happens inside a DB transaction.
 */
export async function ingestUpload(input: IngestUploadInput): Promise<IngestResult> {
  const maxUploadSizeMb = input.maxUploadSizeMb ?? (await getMaxUploadSizeMb());
  const inputBuffer = input.buffer;
  const cleanFilename = input.originalFilename;

  const validation = validateUploadedFile({
    buffer: inputBuffer,
    filename: cleanFilename,
    mimeType: input.declaredMime,
    maxUploadSizeMb,
  });

  if (!validation.ok) {
    return fail(
      validation.code === 'FILE_TOO_LARGE' ? 413 : 400,
      validation.message,
      validation.code
    );
  }

  let finalBuffer: Buffer = inputBuffer;
  let originalSizeBytes = inputBuffer.length;
  let storedSizeBytes = inputBuffer.length;
  let isCompressed = false;

  if (validation.detectedMime === 'application/pdf' && isPdfCompressionEnabled()) {
    try {
      const compressed = await compressPdfBuffer(inputBuffer);
      finalBuffer = compressed.buffer;
      originalSizeBytes = compressed.originalSizeBytes;
      storedSizeBytes = compressed.storedSizeBytes;
      isCompressed = compressed.isCompressed;
    } catch (error) {
      if (error instanceof PdfCompressionError) {
        return fail(422, error.message, error.code);
      }
      return fail(
        500,
        'Gagal memproses kompresi file PDF',
        'COMPRESSION_SERVICE_ERROR'
      );
    }
  }

  let storage: StorageProvider;
  let uploaded: StorageUploadResult;
  try {
    storage = getStorageProvider();
    uploaded = await storage.upload({
      buffer: finalBuffer,
      filename: cleanFilename,
      mimeType: validation.detectedMime,
      subfolder: getCurrentMonthSubfolder(),
    });
  } catch (error) {
    if (error instanceof StorageDisconnectedError) {
      return fail(503, 'Koneksi Google Drive terputus', 'STORAGE_DISCONNECTED');
    }
    return fail(500, 'Gagal mengunggah file ke penyimpanan', 'STORAGE_ERROR');
  }

  try {
    const [fileAsset] = await db
      .insert(fileAssets)
      .values({
        originalFilename: cleanFilename,
        mimeType: validation.detectedMime,
        originalSizeBytes,
        storedSizeBytes,
        isCompressed,
        storageDriver: storage.driver,
        storageKey: uploaded.storageKey,
        storagePath: uploaded.storagePath,
        status: 'PENDING',
        uploadedBy: input.actorUserId,
      })
      .returning({
        id: fileAssets.id,
        originalFilename: fileAssets.originalFilename,
        mimeType: fileAssets.mimeType,
        originalSizeBytes: fileAssets.originalSizeBytes,
        storedSizeBytes: fileAssets.storedSizeBytes,
        isCompressed: fileAssets.isCompressed,
        storagePath: fileAssets.storagePath,
      });

    if (!fileAsset) {
      throw new Error('Insert file_assets did not return a row');
    }
    return { ok: true, fileAsset };
  } catch {
    try {
      await storage.delete(uploaded.storageKey);
    } catch {
      // Best-effort orphan cleanup when DB insert fails.
    }
    return fail(500, 'Gagal menyimpan metadata file', 'DATABASE_ERROR');
  }
}

export class BodyTooLargeError extends Error {}

/**
 * Reads a request or response body, aborting as soon as it exceeds maxBytes. A declared
 * `content-length` over the limit is rejected before anything is read.
 */
export async function readCapped(
  source: Pick<Response, 'headers' | 'body'>,
  maxBytes: number
): Promise<Buffer<ArrayBuffer>> {
  const declared = Number(source.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await source.body?.cancel().catch(() => {});
    throw new BodyTooLargeError();
  }
  if (!source.body) {
    return Buffer.alloc(0);
  }
  const reader = source.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new BodyTooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Server-side ingest of a file the browser uploaded to Vercel Blob.
 *
 * Transit blobs use `access: 'public'` by design choice (@vercel/blob 3 also supports
 * `private`): the URL carries a random suffix, the blob is deleted right after ingest (in
 * `finally`), and the cleanup cron sweeps anything abandoned after 2 hours. The exposure window
 * is brief but real.
 */
export async function ingestBlobUpload(input: {
  blobUrl: string;
  originalFilename: string;
  actorUserId: string;
}): Promise<IngestResult> {
  const storeId = getBlobStoreId();
  if (!storeId) {
    console.error('[uploads] BLOB_READ_WRITE_TOKEN missing or malformed');
    return fail(500, 'Gagal memproses unggahan', 'BLOB_CONFIG_ERROR');
  }
  const allowedUrl = parseAllowedBlobUrl(input.blobUrl, storeId, input.actorUserId);
  if (!allowedUrl) {
    return fail(400, 'URL unggahan tidak valid', 'INVALID_BLOB_URL');
  }

  try {
    const maxUploadSizeMb = await getMaxUploadSizeMb();
    const maxBytes = maxUploadSizeMb * BYTES_PER_MB;

    let buffer: Buffer;
    let declaredMime: string;
    try {
      const response = await fetch(allowedUrl.href, { redirect: 'error' });
      if (!response.ok) {
        return fail(400, 'File unggahan tidak ditemukan', 'BLOB_NOT_FOUND');
      }
      declaredMime = response.headers.get('content-type') ?? '';
      buffer = await readCapped(response, maxBytes + FETCH_SIZE_MARGIN_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLargeError) {
        return fileTooLarge(maxUploadSizeMb);
      }
      return fail(502, 'Gagal membaca file unggahan', 'BLOB_FETCH_ERROR');
    }

    return await ingestUpload({
      buffer,
      originalFilename: input.originalFilename,
      declaredMime,
      actorUserId: input.actorUserId,
      maxUploadSizeMb,
    });
  } finally {
    try {
      await del(allowedUrl.href);
    } catch (error) {
      console.error(
        '[uploads] failed to delete transit blob',
        error instanceof Error ? error.message : 'unknown error'
      );
    }
  }
}
