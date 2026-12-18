import { execFile as execFileCallback } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFile = promisify(execFileCallback);

const DEFAULT_GS_BINARY_PATH = '/usr/bin/gs';
const GS_TIMEOUT_MS = 30_000;
const PDF_MAGIC_PREFIX = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d]);
const GS_FATAL_OUTPUT_REGEX =
  /\*\*\*\* Error:|\*\*\*\* This file requires a password|No pages will be processed|Unrecoverable error/i;

export type PdfCompressionErrorCode = 'PROTECTED_OR_CORRUPT';

/**
 * Typed error raised when Ghostscript rejects a corrupt or password-protected PDF.
 */
export class PdfCompressionError extends Error {
  readonly code: PdfCompressionErrorCode;

  constructor(
    code: PdfCompressionErrorCode = 'PROTECTED_OR_CORRUPT',
    message = 'File PDF terproteksi kata sandi atau rusak'
  ) {
    super(message);
    this.name = 'PdfCompressionError';
    this.code = code;
  }
}

export type PdfCompressionResult = {
  buffer: Buffer;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

const GS_LAUNCH_ERROR_CODES = new Set([
  'ENOENT',
  'EACCES',
  'EPERM',
  'ENOEXEC',
  'EISDIR',
  'ENOTDIR',
]);

function createCorruptOrProtectedError(): PdfCompressionError {
  return new PdfCompressionError(
    'PROTECTED_OR_CORRUPT',
    'File PDF terproteksi kata sandi atau rusak'
  );
}

function isBinaryLaunchError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as NodeJS.ErrnoException).code;
  return typeof code === 'string' && GS_LAUNCH_ERROR_CODES.has(code);
}

/**
 * Whether server-side PDF compression runs. `PDF_COMPRESSION=off|ghostscript` wins;
 * otherwise Ghostscript is used only when the binary exists (it does not on Vercel).
 */
export function isPdfCompressionEnabled(): boolean {
  const setting = process.env.PDF_COMPRESSION?.trim().toLowerCase();
  if (setting === 'off') return false;
  if (setting === 'ghostscript') return true;
  return existsSync(
    /*turbopackIgnore: true*/ process.env.GS_BINARY_PATH?.trim() ||
      DEFAULT_GS_BINARY_PATH
  );
}

/**
 * Compresses a PDF buffer using Ghostscript in an isolated temp directory, keeping the original if larger.
 */
export async function compressPdfBuffer(
  inputBuffer: Buffer
): Promise<PdfCompressionResult> {
  const originalSizeBytes = inputBuffer.length;
  if (originalSizeBytes === 0) {
    throw createCorruptOrProtectedError();
  }

  const gsPath = process.env.GS_BINARY_PATH?.trim() || DEFAULT_GS_BINARY_PATH;
  const tempDir = await mkdtemp(path.join(tmpdir(), 'earsip-pdf-'));
  const inPath = path.join(tempDir, 'input.pdf');
  const outPath = path.join(tempDir, 'output.pdf');

  try {
    await writeFile(inPath, inputBuffer);

    let stdout = '';
    let stderr = '';
    try {
      const res = await execFile(
        gsPath,
        [
          '-sDEVICE=pdfwrite',
          '-dCompatibilityLevel=1.4',
          '-dPDFSETTINGS=/ebook',
          '-dNOPAUSE',
          '-dQUIET',
          '-dBATCH',
          '-dSAFER',
          `-sOutputFile=${outPath}`,
          inPath,
        ],
        { timeout: GS_TIMEOUT_MS }
      );
      stdout = res.stdout ?? '';
      stderr = res.stderr ?? '';
    } catch (error) {
      if (isBinaryLaunchError(error)) {
        throw error;
      }
      throw createCorruptOrProtectedError();
    }

    if (GS_FATAL_OUTPUT_REGEX.test(`${stdout}\n${stderr}`)) {
      throw createCorruptOrProtectedError();
    }

    let compressedBuffer: Buffer;
    try {
      compressedBuffer = await readFile(outPath);
    } catch {
      throw createCorruptOrProtectedError();
    }

    if (
      compressedBuffer.length < PDF_MAGIC_PREFIX.length ||
      !compressedBuffer.subarray(0, PDF_MAGIC_PREFIX.length).equals(PDF_MAGIC_PREFIX)
    ) {
      throw createCorruptOrProtectedError();
    }

    if (compressedBuffer.length >= originalSizeBytes) {
      return {
        buffer: inputBuffer,
        originalSizeBytes,
        storedSizeBytes: originalSizeBytes,
        isCompressed: false,
      };
    }

    return {
      buffer: compressedBuffer,
      originalSizeBytes,
      storedSizeBytes: compressedBuffer.length,
      isCompressed: true,
    };
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}
