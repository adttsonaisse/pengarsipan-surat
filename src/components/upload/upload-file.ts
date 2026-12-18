import { upload as uploadToBlob } from '@vercel/blob/client';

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
  signal?: AbortSignal;
  /** Browser → Blob transfer progress, 0..100 (blob transport only). */
  onTransferProgress?: (percentage: number) => void;
  /** Called once the file reached Blob and the server starts ingesting it (blob transport only). */
  onServerPhase?: () => void;
};

/**
 * Sends a file to POST /api/uploads using the server-configured transport and returns that
 * response, so callers keep their existing error mapping. Throws on network/abort errors.
 */
export async function uploadFile(
  file: File,
  options: UploadFileOptions
): Promise<Response> {
  if (options.transport === 'blob') {
    const blob = await uploadToBlob(
      buildTransitPathname(options.userId, file),
      file,
      {
        access: 'public',
        handleUploadUrl: '/api/uploads/blob-token',
        contentType: file.type,
        abortSignal: options.signal,
        onUploadProgress: ({ percentage }) =>
          options.onTransferProgress?.(percentage),
      }
    );
    options.onServerPhase?.();
    return fetch('/api/uploads', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ blobUrl: blob.url, originalFilename: file.name }),
      signal: options.signal,
    });
  }

  const formData = new FormData();
  formData.append('file', file);
  return fetch('/api/uploads', {
    method: 'POST',
    body: formData,
    signal: options.signal,
  });
}
