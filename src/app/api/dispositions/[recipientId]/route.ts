import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getDispositionErrorInfo,
  getDispositionRecipientDetail,
  updateDispositionRecipient,
} from '@/lib/dispositions/service';
import { updateDispositionStatusSchema } from '@/lib/dispositions/validation';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

function mapRouteError(error: unknown, fallbackMessage: string): NextResponse {
  const mapped = getDispositionErrorInfo(error);
  if (mapped) {
    return NextResponse.json(
      { error: mapped.message },
      { status: mapped.status }
    );
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ recipientId: string }> }
) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const { recipientId } = await params;
  if (!isValidUuid(recipientId)) {
    return NextResponse.json(
      { error: 'ID disposisi tidak valid' },
      { status: 400 }
    );
  }

  try {
    const disposition = await getDispositionRecipientDetail(
      recipientId,
      auth.user
    );
    return NextResponse.json({ disposition }, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memuat detail disposisi');
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ recipientId: string }> }
) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const { recipientId } = await params;
  if (!isValidUuid(recipientId)) {
    return NextResponse.json(
      { error: 'ID disposisi tidak valid' },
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

  const parsed = updateDispositionStatusSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ??
          'Data pembaruan disposisi tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const disposition = await updateDispositionRecipient(
      recipientId,
      parsed.data,
      auth.user
    );
    return NextResponse.json({ disposition }, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memperbarui status disposisi');
  }
}
