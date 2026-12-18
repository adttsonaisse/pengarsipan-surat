import { NextResponse, type NextRequest } from 'next/server';
import {
  getAdminErrorInfo,
  updateUser,
  updateUserSchema,
} from '@/lib/admin/users-departments';
import { requireApiSession } from '@/lib/auth/rbac';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID pengguna tidak valid' },
      { status: 400 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid' },
      { status: 400 }
    );
  }

  const parsed = updateUserSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          'Data pembaruan pengguna tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const user = await updateUser(id, parsed.data, auth.user.id);
    return NextResponse.json({ user }, { status: 200 });
  } catch (error) {
    const mapped = getAdminErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal memperbarui pengguna' },
      { status: 500 }
    );
  }
}
