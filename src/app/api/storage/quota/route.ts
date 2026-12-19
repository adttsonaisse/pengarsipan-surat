import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import { getStorageProvider } from '@/lib/storage';

const QUOTA_UNAVAILABLE_FALLBACK = {
  connected: false,
  unavailable: true,
  accountEmail: null,
  rootFolder: '/e-Arsip',
  usedBytes: 0,
  totalBytes: 0,
  percent: 0,
  lastSyncedAt: null,
} as const;

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const provider = getStorageProvider();
    const quota = await provider.getQuota();
    return NextResponse.json(
      {
        ...quota,
        unavailable: false,
      },
      { status: 200 }
    );
  } catch {
    return NextResponse.json(QUOTA_UNAVAILABLE_FALLBACK, { status: 200 });
  }
}
