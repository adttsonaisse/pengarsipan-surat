import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import { getMaxUploadSizeMb } from '@/lib/upload/ingest';

const UPLOAD_ROLES = ['ADMIN', 'STAF_TU'] as const;
const BYTES_PER_MB = 1024 * 1024;

export async function POST(request: NextRequest): Promise<Response> {
  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json(
      { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  // The completion callback comes from Vercel's servers (no session) and is signature-verified
  // by handleUpload; only token generation (browser) requires an authenticated session.
  if (body?.type === 'blob.generate-client-token') {
    const auth = await requireApiSession([...UPLOAD_ROLES]);
    if ('response' in auth) {
      return auth.response;
    }
  }

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async () => {
        const maxUploadSizeMb = await getMaxUploadSizeMb();
        return {
          allowedContentTypes: ['application/pdf', 'image/jpeg'],
          maximumSizeInBytes: maxUploadSizeMb * BYTES_PER_MB,
          addRandomSuffix: true,
        };
      },
      // Intentionally a no-op: the client POSTs /api/uploads itself, and this callback is not
      // reliable in local dev (Vercel cannot reach localhost).
      onUploadCompleted: async () => {},
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: 'Gagal menyiapkan unggahan', code: 'BLOB_TOKEN_ERROR' },
      { status: 400 }
    );
  }
}
