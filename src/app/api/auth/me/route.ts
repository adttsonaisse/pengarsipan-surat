import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  return NextResponse.json({ user: auth.user }, { status: 200 });
}
