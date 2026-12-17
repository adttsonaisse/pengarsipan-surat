import { execFileSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it, expect } from 'vitest';
import { validateUploadedFile } from '@/lib/upload/validate';
import { compressPdfBuffer, PdfCompressionError } from '@/lib/upload/compress-pdf';

describe('validateUploadedFile', () => {
  it('accepts valid PDF magic bytes within limit', () => {
    const res = validateUploadedFile({
      buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF'),
      filename: 'sk.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 25,
    });
    expect(res).toEqual({ ok: true, detectedMime: 'application/pdf' });
  });

  it('accepts valid JPEG magic bytes for .jpg and .jpeg', () => {
    const jpegRes = validateUploadedFile({
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      filename: 'foto.jpeg',
      mimeType: 'image/jpeg',
      maxUploadSizeMb: 25,
    });
    expect(jpegRes).toEqual({ ok: true, detectedMime: 'image/jpeg' });

    const jpgRes = validateUploadedFile({
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43]),
      filename: 'SCAN-SURAT.JPG',
      mimeType: 'image/jpeg',
      maxUploadSizeMb: 25,
    });
    expect(jpgRes).toEqual({ ok: true, detectedMime: 'image/jpeg' });
  });

  it('rejects spoofed .pdf containing non-PDF bytes (Review Focus #1)', () => {
    const res = validateUploadedFile({
      buffer: Buffer.from('MZ\x90\x00not a pdf'),
      filename: 'malware.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 25,
    });
    expect(res).toEqual({
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
    });
  });

  it('rejects mismatched extension, MIME type, or empty buffer', () => {
    expect(
      validateUploadedFile({
        buffer: Buffer.from('%PDF-1.4\n%%EOF'),
        filename: 'fake.jpg',
        mimeType: 'image/jpeg',
        maxUploadSizeMb: 25,
      })
    ).toEqual({
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
    });

    expect(
      validateUploadedFile({
        buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
        filename: 'image.jpg',
        mimeType: 'image/png',
        maxUploadSizeMb: 25,
      })
    ).toEqual({
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
    });

    expect(
      validateUploadedFile({
        buffer: Buffer.alloc(0),
        filename: 'empty.pdf',
        mimeType: 'application/pdf',
        maxUploadSizeMb: 25,
      })
    ).toEqual({
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
    });
  });

  it('rejects files exceeding dynamic maxUploadSizeMb with exact message', () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(2 * 1024 * 1024)]);
    const res = validateUploadedFile({
      buffer: big,
      filename: 'besar.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 1,
    });
    expect(res).toEqual({
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'Ukuran terlalu besar, maks. 1 MB',
    });
  });
});

function listCompressTempDirs(): string[] {
  return readdirSync(tmpdir()).filter((name) => name.startsWith('earsip-pdf-'));
}

function buildValidPdfWithStream(streamBody: string): Buffer {
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'utf8')} >>\nstream\n${streamBody}\nendstream\nendobj\n`,
  ];

  const header = '%PDF-1.4\n';
  let body = header;
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }

  const xrefOffset = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

describe('compressPdfBuffer', () => {
  const originalGsBinaryPath = process.env.GS_BINARY_PATH;

  afterEach(() => {
    if (originalGsBinaryPath === undefined) {
      delete process.env.GS_BINARY_PATH;
    } else {
      process.env.GS_BINARY_PATH = originalGsBinaryPath;
    }
  });

  it('rethrows ENOENT / EACCES binary launch errors instead of PdfCompressionError', async () => {
    const samplePdf = buildValidPdfWithStream('BT /F1 12 Tf 72 720 Td (Test) Tj ET');
    const before = listCompressTempDirs();

    process.env.GS_BINARY_PATH = '/nonexistent/path/to/gs-missing-binary';
    const missingErr = await compressPdfBuffer(samplePdf).catch((e: unknown) => e);
    expect(missingErr).not.toBeInstanceOf(PdfCompressionError);
    expect((missingErr as NodeJS.ErrnoException).code).toBe('ENOENT');

    const nonExecDir = mkdtempSync(join(tmpdir(), 'earsip-test-noexec-'));
    try {
      const nonExecGs = join(nonExecDir, 'gs');
      writeFileSync(nonExecGs, '#!/bin/sh\nexit 0\n');
      chmodSync(nonExecGs, 0o644);
      process.env.GS_BINARY_PATH = nonExecGs;

      const permErr = await compressPdfBuffer(samplePdf).catch((e: unknown) => e);
      expect(permErr).not.toBeInstanceOf(PdfCompressionError);
      expect((permErr as NodeJS.ErrnoException).code).toBe('EACCES');
    } finally {
      rmSync(nonExecDir, { recursive: true, force: true });
    }

    expect(listCompressTempDirs()).toEqual(before);
  });

  it('throws PdfCompressionError on corrupt PDF without leaking temp files (Review Focus #2)', async () => {
    const before = listCompressTempDirs();

    const err = await compressPdfBuffer(Buffer.from('%PDF-corrupt-garbage')).catch(
      (e: unknown) => e
    );

    expect(err).toBeInstanceOf(PdfCompressionError);
    expect((err as PdfCompressionError).code).toBe('PROTECTED_OR_CORRUPT');
    expect((err as PdfCompressionError).message).toBe(
      'File PDF terproteksi kata sandi atau rusak'
    );
    expect(listCompressTempDirs()).toEqual(before);
  });

  it('throws PdfCompressionError on password-protected PDF without leaking temp files', async () => {
    const fixtureDir = mkdtempSync(join(tmpdir(), 'earsip-test-enc-'));
    try {
      const gsPath = process.env.GS_BINARY_PATH?.trim() || '/usr/bin/gs';
      const plainPath = join(fixtureDir, 'plain.pdf');
      const encPath = join(fixtureDir, 'encrypted.pdf');
      writeFileSync(plainPath, buildValidPdfWithStream('BT /F1 12 Tf 72 720 Td (Rahasia) Tj ET'));

      execFileSync(gsPath, [
        '-sDEVICE=pdfwrite',
        '-dNOPAUSE',
        '-dBATCH',
        '-dQUIET',
        '-sOwnerPassword=ownerpass',
        '-sUserPassword=secretpass',
        `-sOutputFile=${encPath}`,
        plainPath,
      ]);

      const encryptedBuffer = readFileSync(encPath);
      const before = listCompressTempDirs();

      await expect(compressPdfBuffer(encryptedBuffer)).rejects.toMatchObject({
        name: 'PdfCompressionError',
        code: 'PROTECTED_OR_CORRUPT',
        message: 'File PDF terproteksi kata sandi atau rusak',
      });
      expect(listCompressTempDirs()).toEqual(before);
    } finally {
      rmSync(fixtureDir, { recursive: true, force: true });
    }
  });

  it('keeps original buffer when compressed PDF is not smaller (Review Focus #3)', async () => {
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF'
    );
    const before = listCompressTempDirs();
    const result = await compressPdfBuffer(minimalPdf);
    expect(result.storedSizeBytes).toBeLessThanOrEqual(result.originalSizeBytes);
    expect(result.isCompressed).toBe(false);
    expect(result.buffer.equals(minimalPdf)).toBe(true);
    expect(listCompressTempDirs()).toEqual(before);
  });

  it('compresses a compressible PDF and reports smaller storedSizeBytes with isCompressed: true', async () => {
    const repeatedLines = Array.from({ length: 1200 }, () => 'q 1 0 0 1 0 0 cm Q\n').join('');
    const compressiblePdf = buildValidPdfWithStream(repeatedLines);
    const result = await compressPdfBuffer(compressiblePdf);

    expect(result.originalSizeBytes).toBe(compressiblePdf.length);
    expect(result.isCompressed).toBe(true);
    expect(result.storedSizeBytes).toBeLessThan(result.originalSizeBytes);
    expect(result.buffer.length).toBe(result.storedSizeBytes);
    expect(result.buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });
});
