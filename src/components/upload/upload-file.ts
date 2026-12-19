import {
  BlobContentTypeNotAllowedError,
  BlobFileTooLargeError,
  BlobRequestAbortedError,
} from '@vercel/blob';
import { put } from '@vercel/blob/client';

export type ClientUploadTransport = 'blob' | 'multipart';

export function pdfCompressionNote(enabled: boolean): string {
  return enabled ? 'PDF dikompres otomatis' : 'PDF disimpan apa adanya';
}

function extensionFor(file: { name: string; type: string }): string {
  if (file.type === 'application/pdf') return 'pdf';
  if (file.type === 'image/jpeg') return 'jpg';
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'jpg' || ext === 'jpeg') return 'jpg';
  return 'bin';
}

/**
 * Transit pathname: never contains the user's filename. Must match the server's
 * `uploads/<userId>/` prefix check.
 */
export function buildTransitPathname(
  userId: string,
  file: { name: string; type: string },
  uuid: string = crypto.randomUUID()
): string {
  return `uploads/${userId}/${uuid}.${extensionFor(file)}`;
}

export type UploadFileOptions = {
  transport: ClientUploadTransport;
  userId: string;
  maxUploadSizeMb: number;
  signal?: AbortSignal;
  /** Browser → Blob transfer progress, 0..100 (blob transport only). */
  onTransferProgress?: (percentage: number) => void;
  /** Called once the file reached Blob and the server starts ingesting it (blob transport only). */
  onServerPhase?: () => void;
};

function jsonResponse(status: number, body: { error: string; code: string }): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function abortError(): DOMException {
  return new DOMException('Upload dibatalkan', 'AbortError');
}

/**
 * Browser → Blob → server ingest. The client token is requested manually (not via `upload()`),
 * so a 401/403/400 from the token route is returned as-is and callers keep their status mapping.
 * Blob-side size/type rejections are mapped to the same bodies the server uses.
 */
async function uploadViaBlob(file: File, options: UploadFileOptions): Promise<Response> {
  const pathname = buildTransitPathname(options.userId, file);
  // Derive the content type from the extension (handles empty type and image/pjpeg); the server
  // still validates by magic bytes.
  const ext = pathname.split('.').pop();
  const contentType =
    ext === 'pdf' ? 'application/pdf' : ext === 'jpg' ? 'image/jpeg' : file.type;

  const tokenRes = await fetch('/api/uploads/blob-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      type: 'blob.generate-client-token',
      payload: { pathname, clientPayload: null, multipart: false },
    }),
    signal: options.signal,
  });
  if (!tokenRes.ok) {
    return tokenRes;
  }
  const { clientToken } = (await tokenRes.json().catch(() => ({}))) as {
    clientToken?: string;
  };
  if (!clientToken) {
    return jsonResponse(500, {
      error: 'Gagal menyiapkan unggahan',
      code: 'BLOB_TOKEN_ERROR',
    });
  }

  let blobUrl: string;
  try {
    const blob = await put(pathname, file, {
      access: 'public',
      token: clientToken,
      contentType,
      abortSignal: options.signal,
      onUploadProgress: ({ percentage }) =>
        options.onTransferProgress?.(percentage),
    });
    blobUrl = blob.url;
  } catch (error) {
    if (error instanceof BlobRequestAbortedError || options.signal?.aborted) {
      throw abortError();
    }
    if (error instanceof BlobFileTooLargeError) {
      return jsonResponse(413, {
        error: `Ukuran terlalu besar, maks. ${options.maxUploadSizeMb} MB`,
        code: 'FILE_TOO_LARGE',
      });
    }
    if (error instanceof BlobContentTypeNotAllowedError) {
      return jsonResponse(400, {
        error: 'Format tidak didukung, hanya PDF atau JPG',
        code: 'INVALID_FORMAT',
      });
    }
    throw error;
  }

  options.onServerPhase?.();
  return fetch('/api/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ blobUrl, originalFilename: file.name }),
    signal: options.signal,
  });
}

/**
 * Sends a file to POST /api/uploads using the server-configured transport and returns that
 * response, so callers keep their existing error mapping. Throws on network/abort errors.
 */
export async function uploadFile(
  file: File,
  options: UploadFileOptions
): Promise<Response> {
  if (options.transport === 'blob') {
    return uploadViaBlob(file, options);
  }

  const formData = new FormData();
  formData.append('file', file);
  return fetch('/api/uploads', {
    method: 'POST',
    body: formData,
    signal: options.signal,
  });
}
