import { NextResponse, type NextRequest } from 'next/server';
import {
  getLetterDetail,
  getLetterErrorInfo,
  softDeleteLetter,
  updateLetter,
  updateLetterSchema,
} from '@/lib/archive/letters';
import { requireApiSession } from '@/lib/auth/rbac';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

function mapRouteError(error: unknown, fallbackMessage: string): NextResponse {
  const mapped = getLetterErrorInfo(error);
  if (mapped) {
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'ID surat tidak valid' }, { status: 400 });
  }

  try {
    const letter = await getLetterDetail(id);
    return NextResponse.json({ letter }, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memuat detail surat');
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'ID surat tidak valid' }, { status: 400 });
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

  const parsed = updateLetterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Data pembaruan surat tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const letter = await updateLetter(id, parsed.data, auth.user.id);
    return NextResponse.json({ letter }, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memperbarui arsip surat');
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: 'ID surat tidak valid' }, { status: 400 });
  }

  try {
    await softDeleteLetter(id, auth.user.id);
    return NextResponse.json({ ok: true, id }, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal menghapus arsip surat');
  }
}
