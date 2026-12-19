import { NextResponse, type NextRequest } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import { getUploadTransport } from '@/lib/upload/config';
import { normalizeUploadedFilename } from '@/lib/upload/file-route-helpers';
import {
  BodyTooLargeError,
  BYTES_PER_MB,
  fileTooLarge,
  getMaxUploadSizeMb,
  ingestBlobUpload,
  ingestUpload,
  readCapped,
  type IngestResult,
} from '@/lib/upload/ingest';

/** Room for multipart boundaries and part headers on top of the file itself. */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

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

  // formData() buffers the whole body, so the size limit has to be enforced before it runs.
  const maxUploadSizeMb = await getMaxUploadSizeMb();
  let formData: FormData;
  try {
    const body = await readCapped(
      request,
      maxUploadSizeMb * BYTES_PER_MB + MULTIPART_OVERHEAD_BYTES
    );
    formData = await new Response(body, {
      headers: { 'content-type': contentType },
    }).formData();
  } catch (error) {
    if (error instanceof BodyTooLargeError) {
      return toResponse(fileTooLarge(maxUploadSizeMb));
    }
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
      maxUploadSizeMb,
    })
  );
}
