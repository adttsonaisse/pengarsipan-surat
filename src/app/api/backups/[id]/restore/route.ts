import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getBackupErrorInfo,
  restoreConfirmSchema,
  restoreFromBackup,
} from '@/lib/backup/engine';
import {
  RestoreRollbackFailedError,
  RestoreRolledBackError,
} from '@/lib/backup/restore-flow';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID backup tidak valid' },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid' },
      { status: 400 }
    );
  }

  const parsed = restoreConfirmSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          'Konfirmasi restore wajib disetujui',
      },
      { status: 400 }
    );
  }

  try {
    const result = await restoreFromBackup({
      backupJobId: id.toLowerCase(),
      actorUserId: auth.user.id,
    });
    return NextResponse.json(
      {
        ok: true,
        restoredFromId: result.restoredFromId,
        preRestoreBackupId: result.preRestoreBackupId,
      },
      { status: 200 }
    );
  } catch (error) {
    if (error instanceof RestoreRolledBackError) {
      return NextResponse.json(
        {
          error: error.message,
          rolledBack: true,
          preRestoreBackupId: error.preRestoreBackupId,
        },
        { status: 500 }
      );
    }

    if (error instanceof RestoreRollbackFailedError) {
      return NextResponse.json(
        {
          error: error.message,
          rolledBack: false,
          preRestoreBackupId: error.preRestoreBackupId,
        },
        { status: 500 }
      );
    }

    const mapped = getBackupErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }

    return NextResponse.json(
      { error: 'Gagal menjalankan restore database' },
      { status: 500 }
    );
  }
}
