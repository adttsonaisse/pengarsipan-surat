import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getBackupErrorInfo,
  listBackupJobs,
  parseBackupListParams,
} from '@/lib/backup/engine';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const params = parseBackupListParams(request.nextUrl.searchParams);
    const result = await listBackupJobs(params);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const mapped = getBackupErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal memuat riwayat backup' },
      { status: 500 }
    );
  }
}
