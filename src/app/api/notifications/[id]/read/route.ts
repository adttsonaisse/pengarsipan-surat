import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getNotificationErrorInfo,
  markNotificationRead,
} from '@/lib/notifications/service';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

async function handleMarkRead(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID notifikasi tidak valid' },
      { status: 400 }
    );
  }

  try {
    const notification = await markNotificationRead(id, auth.user.id);
    return NextResponse.json({ ok: true, notification }, { status: 200 });
  } catch (error) {
    const mapped = getNotificationErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal menandai notifikasi telah dibaca' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleMarkRead(request, context);
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleMarkRead(request, context);
}
