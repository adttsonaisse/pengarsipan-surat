import path from 'node:path';

export type AllowedUploadMime = 'application/pdf' | 'image/jpeg';

export type ValidateUploadedFileInput = {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  maxUploadSizeMb: number;
};

export type ValidateUploadedFileResult =
  | { ok: true; detectedMime: AllowedUploadMime }
  | { ok: false; code: 'INVALID_FORMAT' | 'FILE_TOO_LARGE'; message: string };

const PDF_MAGIC_BYTES = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
const JPEG_MAGIC_BYTES = Buffer.from([0xff, 0xd8, 0xff]);
const DEFAULT_MAX_UPLOAD_SIZE_MB = 25;
const BYTES_PER_MB = 1024 * 1024;
const INVALID_FORMAT_MESSAGE = 'Format tidak didukung, hanya PDF atau JPG';

function detectValidFormat(
  buffer: Buffer,
  filename: string,
  mimeType: string
): AllowedUploadMime | null {
  const ext = path.extname(filename.trim()).toLowerCase();
  const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';

  if (
    ext === '.pdf' &&
    normalizedMime === 'application/pdf' &&
    buffer.length >= PDF_MAGIC_BYTES.length &&
    buffer.subarray(0, PDF_MAGIC_BYTES.length).equals(PDF_MAGIC_BYTES)
  ) {
    return 'application/pdf';
  }

  if (
    (ext === '.jpg' || ext === '.jpeg') &&
    normalizedMime === 'image/jpeg' &&
    buffer.length >= JPEG_MAGIC_BYTES.length &&
    buffer.subarray(0, JPEG_MAGIC_BYTES.length).equals(JPEG_MAGIC_BYTES)
  ) {
    return 'image/jpeg';
  }

  return null;
}

/**
 * Validates an uploaded file against extension, MIME type, magic bytes, and dynamic MB limit.
 */
export function validateUploadedFile(
  input: ValidateUploadedFileInput
): ValidateUploadedFileResult {
  const detectedMime = detectValidFormat(
    input.buffer,
    input.filename,
    input.mimeType
  );

  if (!detectedMime) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: INVALID_FORMAT_MESSAGE,
    };
  }

  const maxMb =
    Number.isFinite(input.maxUploadSizeMb) && input.maxUploadSizeMb > 0
      ? input.maxUploadSizeMb
      : DEFAULT_MAX_UPLOAD_SIZE_MB;
  const maxBytes = maxMb * BYTES_PER_MB;

  if (input.buffer.length > maxBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `Ukuran terlalu besar, maks. ${maxMb} MB`,
    };
  }

  return { ok: true, detectedMime };
}
