import path from 'node:path';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { db } from '@/db';
import { fileAssets } from '@/db/schema';
import { requireApiSession } from '@/lib/auth/rbac';
import { getStorageProvider, StorageDisconnectedError } from '@/lib/storage';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/g;

/**
 * Checks whether a route parameter is a valid PostgreSQL UUID string.
 */
export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

/**
 * Strips directory prefixes, control bytes, and `..` sequences from an uploaded filename.
 */
export function normalizeUploadedFilename(rawFilename: string): string {
  const withoutControls = rawFilename.replace(CONTROL_CHAR_REGEX, '');
  const baseName = path.posix
    .basename(withoutControls.replace(/\\/g, '/'))
    .trim();

  if (!baseName || baseName === '.' || baseName === '..') {
    return '';
  }

  return baseName.replace(/\.{2,}/g, '.');
}

function encodeRfc5987ValueChars(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*!]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Builds an injection-safe Content-Disposition header with ASCII fallback and RFC 5987 `filename*`.
 */
export function buildContentDisposition(
  disposition: 'inline' | 'attachment',
  rawFilename: string
): string {
  const safeName =
    rawFilename
      .replace(CONTROL_CHAR_REGEX, '')
      .replace(/[/\\]/g, '_')
      .trim() || 'file';

  const asciiFallback =
    safeName
      .replace(/["\\;\r\n]/g, '_')
      .replace(/[^\x20-\x7e]/g, '_')
      .trim() || 'file';

  return `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodeRfc5987ValueChars(safeName)}`;
}

function sanitizeContentType(mimeType: string): string {
  const clean = mimeType
    .split(';')[0]
    ?.replace(CONTROL_CHAR_REGEX, '')
    .trim();
  return clean || 'application/octet-stream';
}

function isStorageNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const err = error as {
    code?: string | number;
    status?: number;
    response?: { status?: number };
  };
  return (
    err.code === 'ENOENT' ||
    err.code === 404 ||
    err.status === 404 ||
    err.response?.status === 404
  );
}

/**
 * Serves a stored file asset for authenticated preview (`inline`) or download (`attachment`).
 */
export async function serveFileAsset(
  id: string,
  disposition: 'inline' | 'attachment'
): Promise<Response> {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID file tidak valid', code: 'INVALID_ID' },
      { status: 400 }
    );
  }

  const [asset] = await db
    .select({
      id: fileAssets.id,
      originalFilename: fileAssets.originalFilename,
      mimeType: fileAssets.mimeType,
      storageDriver: fileAssets.storageDriver,
      storageKey: fileAssets.storageKey,
    })
    .from(fileAssets)
    .where(eq(fileAssets.id, id))
    .limit(1);

  if (!asset) {
    return NextResponse.json(
      { error: 'File tidak ditemukan', code: 'NOT_FOUND' },
      { status: 404 }
    );
  }

  try {
    const storage = getStorageProvider(asset.storageDriver);
    // Streamed: Vercel rejects non-streamed function responses over 4.5 MB.
    const downloaded = await storage.downloadStream(asset.storageKey);
    const headers: Record<string, string> = {
      'Content-Type': sanitizeContentType(asset.mimeType),
      'Content-Disposition': buildContentDisposition(
        disposition,
        asset.originalFilename
      ),
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    };
    if (typeof downloaded.size === 'number') {
      headers['Content-Length'] = String(downloaded.size);
    }

    return new Response(downloaded.stream, { status: 200, headers });
  } catch (error) {
    if (error instanceof StorageDisconnectedError) {
      return NextResponse.json(
        {
          error: 'Koneksi Google Drive terputus',
          code: 'STORAGE_DISCONNECTED',
        },
        { status: 503 }
      );
    }

    if (isStorageNotFoundError(error)) {
      return NextResponse.json(
        {
          error: 'File tidak ditemukan di penyimpanan',
          code: 'FILE_NOT_FOUND',
        },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        error: 'Gagal mengambil file dari penyimpanan',
        code: 'STORAGE_ERROR',
      },
      { status: 500 }
    );
  }
}
