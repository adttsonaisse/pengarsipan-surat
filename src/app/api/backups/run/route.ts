import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getBackupErrorInfo,
  resolveBackupRunHttpResult,
  runBackupJob,
} from '@/lib/backup/engine';

export const maxDuration = 300;

export async function POST() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const backup = await runBackupJob({
      triggerType: 'MANUAL',
      actorUserId: auth.user.id,
    });
    const result = resolveBackupRunHttpResult(backup);
    return NextResponse.json(result.body, { status: result.status });
  } catch (error) {
    const mapped = getBackupErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal menjalankan backup database' },
      { status: 500 }
    );
  }
}
