import { NextResponse, type NextRequest } from 'next/server';
import {
  deleteDepartment,
  getAdminErrorInfo,
  updateDepartment,
  updateDepartmentSchema,
} from '@/lib/admin/users-departments';
import { requireApiSession } from '@/lib/auth/rbac';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

function mapAdminRouteError(
  error: unknown,
  fallbackMessage: string
): NextResponse {
  const mapped = getAdminErrorInfo(error);
  if (mapped) {
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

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
      { error: 'ID bagian tidak valid' },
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

  const parsed = updateDepartmentSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          'Data pembaruan bagian tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const department = await updateDepartment(id, parsed.data, auth.user.id);
    return NextResponse.json({ department }, { status: 200 });
  } catch (error) {
    return mapAdminRouteError(error, 'Gagal memperbarui bagian');
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json(
      { error: 'ID bagian tidak valid' },
      { status: 400 }
    );
  }

  try {
    await deleteDepartment(id, auth.user.id);
    return NextResponse.json({ ok: true, id: id.toLowerCase() }, { status: 200 });
  } catch (error) {
    return mapAdminRouteError(error, 'Gagal menghapus bagian');
  }
}
