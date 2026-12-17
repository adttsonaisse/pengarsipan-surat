import { eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { fileAssets, systemSettings } from '@/db/schema';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getStorageProvider,
  StorageDisconnectedError,
  type StorageProvider,
  type StorageUploadResult,
} from '@/lib/storage';
import { compressPdfBuffer, PdfCompressionError } from '@/lib/upload/compress-pdf';
import { normalizeUploadedFilename } from '@/lib/upload/file-route-helpers';
import { validateUploadedFile } from '@/lib/upload/validate';

const DEFAULT_SETTINGS_ID = 'default';
const DEFAULT_MAX_UPLOAD_SIZE_MB = 25;

function getCurrentMonthSubfolder(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}/${month}`;
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  const fileEntry = formData.get('file');
  if (
    !fileEntry ||
    typeof fileEntry === 'string' ||
    typeof fileEntry.arrayBuffer !== 'function'
  ) {
    return NextResponse.json(
      { error: 'File wajib diunggah', code: 'MISSING_FILE' },
      { status: 400 }
    );
  }

  const [settings] = await db
    .select({ maxUploadSizeMb: systemSettings.maxUploadSizeMb })
    .from(systemSettings)
    .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
    .limit(1);

  const maxUploadSizeMb =
    settings?.maxUploadSizeMb && settings.maxUploadSizeMb > 0
      ? settings.maxUploadSizeMb
      : DEFAULT_MAX_UPLOAD_SIZE_MB;

  const rawFilename =
    'name' in fileEntry && typeof fileEntry.name === 'string'
      ? fileEntry.name
      : '';
  const cleanFilename = normalizeUploadedFilename(rawFilename);
  const inputBuffer = Buffer.from(await fileEntry.arrayBuffer());

  const validation = validateUploadedFile({
    buffer: inputBuffer,
    filename: cleanFilename,
    mimeType: fileEntry.type || '',
    maxUploadSizeMb,
  });

  if (!validation.ok) {
    return NextResponse.json(
      { error: validation.message, code: validation.code },
      { status: validation.code === 'FILE_TOO_LARGE' ? 413 : 400 }
    );
  }

  let finalBuffer: Buffer = inputBuffer;
  let originalSizeBytes = inputBuffer.length;
  let storedSizeBytes = inputBuffer.length;
  let isCompressed = false;

  if (validation.detectedMime === 'application/pdf') {
    try {
      const compressed = await compressPdfBuffer(inputBuffer);
      finalBuffer = compressed.buffer;
      originalSizeBytes = compressed.originalSizeBytes;
      storedSizeBytes = compressed.storedSizeBytes;
      isCompressed = compressed.isCompressed;
    } catch (error) {
      if (error instanceof PdfCompressionError) {
        return NextResponse.json(
          { error: error.message, code: error.code },
          { status: 422 }
        );
      }

      return NextResponse.json(
        {
          error: 'Gagal memproses kompresi file PDF',
          code: 'COMPRESSION_SERVICE_ERROR',
        },
        { status: 500 }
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
      return NextResponse.json(
        {
          error: 'Koneksi Google Drive terputus',
          code: 'STORAGE_DISCONNECTED',
        },
        { status: 503 }
      );
    }

    return NextResponse.json(
      {
        error: 'Gagal mengunggah file ke penyimpanan',
        code: 'STORAGE_ERROR',
      },
      { status: 500 }
    );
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
        uploadedBy: auth.user.id,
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

    return NextResponse.json({ fileAsset }, { status: 201 });
  } catch {
    try {
      await storage.delete(uploaded.storageKey);
    } catch {
      // Best-effort orphan cleanup when DB insert fails.
    }

    return NextResponse.json(
      { error: 'Gagal menyimpan metadata file', code: 'DATABASE_ERROR' },
      { status: 500 }
    );
  }
}
