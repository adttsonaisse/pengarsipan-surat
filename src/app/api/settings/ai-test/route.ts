import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';

export async function POST() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  return NextResponse.json(
    {
      status: 'COMING_SOON',
      message: 'Fitur AI Pembaca Tanggal Surat segera aktif pada versi V1',
    },
    { status: 501 }
  );
}
