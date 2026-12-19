import { NextResponse, type NextRequest } from 'next/server';
import {
  createLetterCategory,
  DuplicateLabelError,
  extractLabelNameFromBody,
  LabelValidationError,
  listLetterCategories,
} from '@/lib/archive/categories';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const categories = await listLetterCategories();
  return NextResponse.json({ categories }, { status: 200 });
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

  try {
    const rawName = extractLabelNameFromBody(rawBody);
    const category = await createLetterCategory(rawName, auth.user.id);
    return NextResponse.json({ category }, { status: 201 });
  } catch (error) {
    if (error instanceof LabelValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof DuplicateLabelError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: 'Gagal menyimpan kategori surat' },
      { status: 500 }
    );
  }
}
