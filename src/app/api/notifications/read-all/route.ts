import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import { markAllNotificationsRead } from '@/lib/notifications/service';

async function handleMarkAllRead() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const { updatedCount } = await markAllNotificationsRead(auth.user.id);
    return NextResponse.json({ ok: true, updatedCount }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Gagal menandai semua notifikasi telah dibaca' },
      { status: 500 }
    );
  }
}

export async function POST() {
  return handleMarkAllRead();
}

export async function PATCH() {
  return handleMarkAllRead();
}
