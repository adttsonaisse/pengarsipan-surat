import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getNotificationErrorInfo,
  listUserNotifications,
  parseNotificationListParams,
} from '@/lib/notifications/service';

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const params = parseNotificationListParams(request.nextUrl.searchParams);
    const result = await listUserNotifications(auth.user.id, params);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    const mapped = getNotificationErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal memuat notifikasi' },
      { status: 500 }
    );
  }
}
