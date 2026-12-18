import { handleUpload, type HandleUploadBody } from '@vercel/blob/client';
import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  getUploadTransport,
  TRANSIT_NAME_PATTERN,
  transitPrefixFor,
} from '@/lib/upload/config';
import { getMaxUploadSizeMb } from '@/lib/upload/ingest';

const BYTES_PER_MB = 1024 * 1024;

export async function POST(request: NextRequest): Promise<Response> {
  if (getUploadTransport() !== 'blob') {
    return NextResponse.json(
      { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  let body: HandleUploadBody;
  try {
    body = (await request.json()) as HandleUploadBody;
  } catch {
    return NextResponse.json(
      { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  // Only token generation is served. No `onUploadCompleted` is registered, so no callback URL
  // is embedded in the token and the client POSTs /api/uploads itself after the transfer.
  if (body?.type !== 'blob.generate-client-token') {
    return NextResponse.json(
      { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
      { status: 400 }
    );
  }

  const requiredPrefix = transitPrefixFor(auth.user.id);

  try {
    const result = await handleUpload({
      request,
      body,
      onBeforeGenerateToken: async (pathname) => {
        if (
          !pathname.startsWith(requiredPrefix) ||
          !TRANSIT_NAME_PATTERN.test(pathname.slice(requiredPrefix.length))
        ) {
          throw new Error('Pathname unggahan tidak valid');
        }
        const maxUploadSizeMb = await getMaxUploadSizeMb();
        return {
          allowedContentTypes: ['application/pdf', 'image/jpeg'],
          maximumSizeInBytes: maxUploadSizeMb * BYTES_PER_MB,
          addRandomSuffix: true,
        };
      },
    });
    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { error: 'Gagal menyiapkan unggahan', code: 'BLOB_TOKEN_ERROR' },
      { status: 400 }
    );
  }
}
