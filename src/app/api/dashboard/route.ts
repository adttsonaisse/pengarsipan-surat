import { NextResponse } from 'next/server';
import { getDashboardSummary } from '@/lib/archive/dashboard';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const summary = await getDashboardSummary(auth.user);
    return NextResponse.json(summary, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat ringkasan dashboard' },
      { status: 500 }
    );
  }
}
