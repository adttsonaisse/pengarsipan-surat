import { NextResponse, type NextRequest } from 'next/server';
import {
  createUser,
  createUserSchema,
  getAdminErrorInfo,
  listUsers,
} from '@/lib/admin/users-departments';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const users = await listUsers();
    return NextResponse.json({ users }, { status: 200 });
  } catch {
    return NextResponse.json(
      { error: 'Gagal memuat daftar pengguna' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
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

  const parsed = createUserSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Data pengguna tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const user = await createUser(parsed.data, auth.user.id);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    const mapped = getAdminErrorInfo(error);
    if (mapped) {
      return NextResponse.json(
        { error: mapped.message },
        { status: mapped.status }
      );
    }
    return NextResponse.json(
      { error: 'Gagal menambahkan pengguna' },
      { status: 500 }
    );
  }
}
