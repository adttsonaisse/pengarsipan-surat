import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  createDisposition,
  getDispositionErrorInfo,
  listDispositions,
  parseDispositionFilterParams,
} from '@/lib/dispositions/service';
import { createDispositionSchema } from '@/lib/dispositions/validation';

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

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const filter = parseDispositionFilterParams(request.nextUrl.searchParams);
    const result = await listDispositions(filter, auth.user);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memuat daftar disposisi');
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU', 'PIMPINAN']);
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

  const parsed = createDispositionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ?? 'Data disposisi tidak valid',
      },
      { status: 400 }
    );
  }

  try {
    const result = await createDisposition(parsed.data, auth.user);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return mapRouteError(error, 'Gagal mengirim disposisi');
  }
}
