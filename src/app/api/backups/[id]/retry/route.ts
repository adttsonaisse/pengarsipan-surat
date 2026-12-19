import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getBackupErrorInfo,
  resolveBackupRunHttpResult,
  retryBackupJob,
} from '@/lib/backup/engine';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export const maxDuration = 300;

export async function POST(
  _request: NextRequest,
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

  try {
    const backup = await retryBackupJob({
      failedJobId: id.toLowerCase(),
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
      { error: 'Gagal mengulang backup database' },
      { status: 500 }
    );
  }
}
