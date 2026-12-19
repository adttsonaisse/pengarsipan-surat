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

  // Atomically claim the PENDING row before deleting from external storage to prevent TOCTOU races.
  const [claimed] = await db
    .update(fileAssets)
    .set({ status: 'ORPHANED' })
    .where(and(eq(fileAssets.id, id), eq(fileAssets.status, 'PENDING')))
    .returning({
      id: fileAssets.id,
      storageDriver: fileAssets.storageDriver,
      storageKey: fileAssets.storageKey,
    });

  if (!claimed) {
    const [existing] = await db
      .select({ id: fileAssets.id })
      .from(fileAssets)
      .where(eq(fileAssets.id, id))
      .limit(1);

    if (!existing) {
      return NextResponse.json(
        { error: 'File tidak ditemukan', code: 'NOT_FOUND' },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        error: 'File sudah terlampir pada arsip dan tidak dapat dihapus langsung',
        code: 'FILE_NOT_PENDING',
      },
      { status: 409 }
    );
  }

  try {
    const storage = getStorageProvider(claimed.storageDriver);
    await storage.delete(claimed.storageKey);
  } catch (error) {
    try {
      await db
        .update(fileAssets)
        .set({ status: 'PENDING' })
        .where(and(eq(fileAssets.id, claimed.id), eq(fileAssets.status, 'ORPHANED')));
    } catch {
      // Best-effort revert when storage deletion fails.
    }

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

  await db
    .delete(fileAssets)
    .where(and(eq(fileAssets.id, claimed.id), eq(fileAssets.status, 'ORPHANED')));

  return NextResponse.json({ ok: true, id: claimed.id }, { status: 200 });
}
