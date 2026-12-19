import { NextResponse, type NextRequest } from 'next/server';
import {
  createLetter,
  createLetterSchema,
  getLetterErrorInfo,
  listLetters,
  parseLetterFilterParams,
} from '@/lib/archive/letters';
import { requireApiSession } from '@/lib/auth/rbac';

function mapRouteError(error: unknown, fallbackMessage: string): NextResponse {
  const mapped = getLetterErrorInfo(error);
  if (mapped) {
    return NextResponse.json({ error: mapped.message }, { status: mapped.status });
  }
  return NextResponse.json({ error: fallbackMessage }, { status: 500 });
}

export async function GET(request: NextRequest) {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  try {
    const filter = parseLetterFilterParams(request.nextUrl.searchParams);
    const result = await listLetters(filter);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    return mapRouteError(error, 'Gagal memuat daftar arsip surat');
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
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

  const parsed = createLetterSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Data surat tidak valid' },
      { status: 400 }
    );
  }

  try {
    const result = await createLetter(parsed.data, auth.user.id);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return mapRouteError(error, 'Gagal menyimpan arsip surat');
  }
}
