import { NextResponse, type NextRequest } from 'next/server';
import {
  DuplicateLabelError,
  extractLabelNameFromBody,
  LabelValidationError,
} from '@/lib/archive/categories';
import {
  createDocumentType,
  listDocumentTypes,
} from '@/lib/archive/document-types';
import { requireApiSession } from '@/lib/auth/rbac';

export async function GET() {
  const auth = await requireApiSession();
  if ('response' in auth) {
    return auth.response;
  }

  const documentTypes = await listDocumentTypes();
  return NextResponse.json({ documentTypes }, { status: 200 });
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
    const documentType = await createDocumentType(rawName, auth.user.id);
    return NextResponse.json({ documentType }, { status: 201 });
  } catch (error) {
    if (error instanceof LabelValidationError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if (error instanceof DuplicateLabelError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return NextResponse.json(
      { error: 'Gagal menyimpan jenis dokumen' },
      { status: 500 }
    );
  }
}
