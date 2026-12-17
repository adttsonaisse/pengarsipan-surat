import { and, eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { fileAssets } from '@/db/schema';
import { requireApiSession } from '@/lib/auth/rbac';
import { getStorageProvider, StorageDisconnectedError } from '@/lib/storage';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID file tidak valid', code: 'INVALID_ID' },
      { status: 400 }
    );
  }

  const [asset] = await db
    .select({
      id: fileAssets.id,
      status: fileAssets.status,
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

  if (asset.status !== 'PENDING') {
    return NextResponse.json(
      {
        error: 'File sudah terlampir pada arsip dan tidak dapat dihapus langsung',
        code: 'FILE_NOT_PENDING',
      },
      { status: 409 }
    );
  }

  try {
    const storage = getStorageProvider(asset.storageDriver);
    await storage.delete(asset.storageKey);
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
        error: 'Gagal menghapus file dari penyimpanan',
        code: 'STORAGE_ERROR',
      },
      { status: 500 }
    );
  }

  const [deleted] = await db
    .delete(fileAssets)
    .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'PENDING')))
    .returning({ id: fileAssets.id });

  if (!deleted) {
    return NextResponse.json(
      {
        error: 'File sudah terlampir pada arsip dan tidak dapat dihapus langsung',
        code: 'FILE_NOT_PENDING',
      },
      { status: 409 }
    );
  }

  return NextResponse.json({ ok: true, id: deleted.id }, { status: 200 });
}
