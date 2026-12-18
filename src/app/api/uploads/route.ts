import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import { getUploadTransport } from '@/lib/upload/config';
import { normalizeUploadedFilename } from '@/lib/upload/file-route-helpers';
import {
  ingestBlobUpload,
  ingestUpload,
  type IngestResult,
} from '@/lib/upload/ingest';

function toResponse(result: IngestResult): NextResponse {
  if (result.ok) {
    return NextResponse.json({ fileAsset: result.fileAsset }, { status: 201 });
  }
  return NextResponse.json(
    { error: result.error, code: result.code },
    { status: result.status }
  );
}

function invalidPayload(): NextResponse {
  return NextResponse.json(
    { error: 'Payload upload tidak valid', code: 'INVALID_REQUEST' },
    { status: 400 }
  );
}

async function handleBlobIngest(
  request: NextRequest,
  actorUserId: string
): Promise<NextResponse> {
  // The fetch-by-URL path exists only for the Vercel Blob transport.
  if (getUploadTransport() !== 'blob') {
    return invalidPayload();
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalidPayload();
  }

  const { blobUrl, originalFilename } = (body ?? {}) as {
    blobUrl?: unknown;
    originalFilename?: unknown;
  };
  if (typeof blobUrl !== 'string' || typeof originalFilename !== 'string') {
    return invalidPayload();
  }

  return toResponse(
    await ingestBlobUpload({
      blobUrl,
      originalFilename: normalizeUploadedFilename(originalFilename),
      actorUserId,
    })
  );
}

export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN', 'STAF_TU']);
  if ('response' in auth) {
    return auth.response;
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.toLowerCase().startsWith('application/json')) {
    return handleBlobIngest(request, auth.user.id);
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return invalidPayload();
  }

  const fileEntry = formData.get('file');
  if (
    !fileEntry ||
    typeof fileEntry === 'string' ||
    typeof fileEntry.arrayBuffer !== 'function'
  ) {
    return NextResponse.json(
      { error: 'File wajib diunggah', code: 'MISSING_FILE' },
      { status: 400 }
    );
  }

  const rawFilename =
    'name' in fileEntry && typeof fileEntry.name === 'string'
      ? fileEntry.name
      : '';

  return toResponse(
    await ingestUpload({
      buffer: Buffer.from(await fileEntry.arrayBuffer()),
      originalFilename: normalizeUploadedFilename(rawFilename),
      declaredMime: fileEntry.type || '',
      actorUserId: auth.user.id,
    })
  );
}
