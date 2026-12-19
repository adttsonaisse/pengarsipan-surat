import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockGetStorageProvider = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockDbUpdate = vi.fn();
const mockDbDelete = vi.fn();

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock('@/lib/storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/storage')>(
    '@/lib/storage'
  );
  return {
    ...actual,
    getStorageProvider: (...args: unknown[]) => mockGetStorageProvider(...args),
  };
});

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    update: (...args: unknown[]) => mockDbUpdate(...args),
    delete: (...args: unknown[]) => mockDbDelete(...args),
  },
}));

import { StorageDisconnectedError } from '@/lib/storage';
import { POST as uploadPost } from '@/app/api/uploads/route';
import { GET as previewGet } from '@/app/api/files/[id]/preview/route';
import { GET as downloadGet } from '@/app/api/files/[id]/download/route';
import { DELETE as fileDelete } from '@/app/api/files/[id]/route';

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina Setiawati',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf Tata Usaha',
  role: 'STAF_TU',
  departmentId: null,
};

const VALID_FILE_ID = '11111111-1111-4111-8111-111111111111';

const VALID_MINIMAL_PDF = Buffer.from(
  '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF'
);

const VALID_JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

function mockSelectRows(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

function makeUploadRequest(file: File | null): NextRequest {
  const formData = new FormData();
  if (file) {
    formData.set('file', file);
  }
  return new NextRequest('http://localhost:3000/api/uploads', {
    method: 'POST',
    body: formData,
  });
}

/** 50 MB multipart body served in 256 KB chunks; `pulled()` counts how many were read. */
function makeStreamedUploadRequest(headers: Record<string, string> = {}) {
  const chunk = new Uint8Array(256 * 1024);
  let count = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        count += 1;
        controller.enqueue(chunk);
        if (count === 200) controller.close();
      },
    },
    { highWaterMark: 0 }
  );
  const request = new NextRequest('http://localhost:3000/api/uploads', {
    method: 'POST',
    headers: { 'content-type': 'multipart/form-data; boundary=x', ...headers },
    body,
    duplex: 'half',
  });
  return { request, pulled: () => count };
}

describe('Upload & File API routes', () => {
  const originalGsBinaryPath = process.env.GS_BINARY_PATH;

  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockGetStorageProvider.mockReset();
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockDbUpdate.mockReset();
    mockDbDelete.mockReset();
  });

  afterEach(() => {
    delete process.env.PDF_COMPRESSION;
    if (originalGsBinaryPath === undefined) {
      delete process.env.GS_BINARY_PATH;
    } else {
      process.env.GS_BINARY_PATH = originalGsBinaryPath;
    }
  });

  describe('POST /api/uploads', () => {
    it('enforces ADMIN or STAF_TU role and returns 403 for BAGIAN', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(
          JSON.stringify({ error: 'Anda tidak memiliki akses ke fitur ini' }),
          { status: 403 }
        ),
      });

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_MINIMAL_PDF], 'surat.pdf', { type: 'application/pdf' })
        )
      );

      expect(res.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN', 'STAF_TU']);
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
    });

    it('rejects spoofed PDF with 400 INVALID_FORMAT', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 25 }]);

      const res = await uploadPost(
        makeUploadRequest(
          new File([Buffer.from('MZ\x90\x00not a pdf')], 'malware.pdf', {
            type: 'application/pdf',
          })
        )
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'Format tidak didukung, hanya PDF atau JPG',
        code: 'INVALID_FORMAT',
      });
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
    });

    it('enforces dynamic maxUploadSizeMb from system_settings and returns 413', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 1 }]);

      const oversized = Buffer.concat([
        Buffer.from('%PDF-1.4\n'),
        Buffer.alloc(1.5 * 1024 * 1024),
      ]);
      const res = await uploadPost(
        makeUploadRequest(
          new File([oversized], 'besar.pdf', { type: 'application/pdf' })
        )
      );

      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({
        error: 'Ukuran terlalu besar, maks. 1 MB',
        code: 'FILE_TOO_LARGE',
      });
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
    });

    it('rejects an oversized declared content-length without reading the body', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 1 }]);
      const { request, pulled } = makeStreamedUploadRequest({
        'content-length': String(50 * 1024 * 1024),
      });

      const res = await uploadPost(request);

      expect(res.status).toBe(413);
      expect(await res.json()).toEqual({
        error: 'Ukuran terlalu besar, maks. 1 MB',
        code: 'FILE_TOO_LARGE',
      });
      expect(pulled()).toBe(0);
    });

    it('stops reading a body without content-length once it passes the limit', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 1 }]);
      const { request, pulled } = makeStreamedUploadRequest();

      const res = await uploadPost(request);

      expect(res.status).toBe(413);
      // 1 MB limit + 64 KB multipart allowance, read in 256 KB chunks (the source has 200).
      expect(pulled()).toBeLessThanOrEqual(6);
    });

    it('accepts a file of exactly the configured limit', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 1 }]);
      const upload = vi.fn().mockRejectedValue(new StorageDisconnectedError('x'));
      mockGetStorageProvider.mockReturnValueOnce({ driver: 'LOCAL', upload });
      const exact = Buffer.alloc(1024 * 1024);
      VALID_JPEG_BYTES.copy(exact);

      await uploadPost(
        makeUploadRequest(new File([exact], 'pas.jpg', { type: 'image/jpeg' }))
      );

      expect(upload).toHaveBeenCalledTimes(1);
    });

    it('returns 422 when uploaded PDF is corrupt or password-protected', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([]);

      const res = await uploadPost(
        makeUploadRequest(
          new File([Buffer.from('%PDF-corrupt-garbage')], 'rusak.pdf', {
            type: 'application/pdf',
          })
        )
      );

      expect(res.status).toBe(422);
      expect(await res.json()).toEqual({
        error: 'File PDF terproteksi kata sandi atau rusak',
        code: 'PROTECTED_OR_CORRUPT',
      });
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
    });

    it('returns structured 500 JSON when Ghostscript binary fails to launch (ENOENT)', async () => {
      process.env.GS_BINARY_PATH = '/nonexistent/path/to/gs-missing-binary';
      process.env.PDF_COMPRESSION = 'ghostscript';
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 25 }]);

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_MINIMAL_PDF], 'valid.pdf', { type: 'application/pdf' })
        )
      );

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: 'Gagal memproses kompresi file PDF',
        code: 'COMPRESSION_SERVICE_ERROR',
      });
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
      expect(mockDbInsert).not.toHaveBeenCalled();
    });

    it('returns 503 with exact message on StorageDisconnectedError', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 25 }]);
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'GDRIVE',
        upload: vi
          .fn()
          .mockRejectedValue(
            new StorageDisconnectedError('Koneksi Google Drive terputus')
          ),
        delete: vi.fn(),
      });

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_JPEG_BYTES], 'foto.jpg', { type: 'image/jpeg' })
        )
      );

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: 'Koneksi Google Drive terputus',
        code: 'STORAGE_DISCONNECTED',
      });
      expect(mockDbInsert).not.toHaveBeenCalled();
    });

    it('uploads to YYYY/MM subfolder, inserts PENDING file_assets, and returns 201', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 25 }]);

      const mockUpload = vi.fn().mockResolvedValue({
        storageKey: '2026/12/uuid-sk.pdf',
        storagePath: '/e-Arsip/2026/12/uuid-sk.pdf',
      });
      const mockStorageDelete = vi.fn();
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'LOCAL',
        upload: mockUpload,
        delete: mockStorageDelete,
      });

      const createdRow = {
        id: VALID_FILE_ID,
        originalFilename: 'sk.pdf',
        mimeType: 'application/pdf',
        originalSizeBytes: VALID_MINIMAL_PDF.length,
        storedSizeBytes: VALID_MINIMAL_PDF.length,
        isCompressed: false,
        storagePath: '/e-Arsip/2026/12/uuid-sk.pdf',
      };
      const returning = vi.fn().mockResolvedValue([createdRow]);
      const values = vi.fn().mockReturnValue({ returning });
      mockDbInsert.mockReturnValueOnce({ values });

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_MINIMAL_PDF], 'sk.pdf', { type: 'application/pdf' })
        )
      );

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ fileAsset: createdRow });
      expect(mockUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'sk.pdf',
          mimeType: 'application/pdf',
          subfolder: expect.stringMatching(/^\d{4}\/\d{2}$/),
        })
      );
      expect(values).toHaveBeenCalledWith(
        expect.objectContaining({
          originalFilename: 'sk.pdf',
          mimeType: 'application/pdf',
          storageDriver: 'LOCAL',
          storageKey: '2026/12/uuid-sk.pdf',
          storagePath: '/e-Arsip/2026/12/uuid-sk.pdf',
          status: 'PENDING',
          uploadedBy: STAF_TU_USER.id,
        })
      );
      expect(mockStorageDelete).not.toHaveBeenCalled();
    });

    it('uploads valid JPEG without PDF compression and returns 201', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([]);

      const mockUpload = vi.fn().mockResolvedValue({
        storageKey: '2026/12/uuid-foto.jpg',
        storagePath: '/e-Arsip/2026/12/uuid-foto.jpg',
      });
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'LOCAL',
        upload: mockUpload,
        delete: vi.fn(),
      });

      const createdRow = {
        id: VALID_FILE_ID,
        originalFilename: 'foto.jpg',
        mimeType: 'image/jpeg',
        originalSizeBytes: VALID_JPEG_BYTES.length,
        storedSizeBytes: VALID_JPEG_BYTES.length,
        isCompressed: false,
        storagePath: '/e-Arsip/2026/12/uuid-foto.jpg',
      };
      const returning = vi.fn().mockResolvedValue([createdRow]);
      const values = vi.fn().mockReturnValue({ returning });
      mockDbInsert.mockReturnValueOnce({ values });

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_JPEG_BYTES], '../../foto.jpg', { type: 'image/jpeg' })
        )
      );

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({ fileAsset: createdRow });
      expect(mockUpload).toHaveBeenCalledWith(
        expect.objectContaining({
          filename: 'foto.jpg',
          mimeType: 'image/jpeg',
        })
      );
    });

    it('cleans up uploaded storage object when DB insert fails (orphan cleanup)', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([{ maxUploadSizeMb: 25 }]);

      const mockStorageDelete = vi.fn().mockResolvedValue(undefined);
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'LOCAL',
        upload: vi.fn().mockResolvedValue({
          storageKey: '2026/12/orphan.jpg',
          storagePath: '/e-Arsip/2026/12/orphan.jpg',
        }),
        delete: mockStorageDelete,
      });

      const returning = vi
        .fn()
        .mockRejectedValue(new Error('DB constraint failure'));
      const values = vi.fn().mockReturnValue({ returning });
      mockDbInsert.mockReturnValueOnce({ values });

      const res = await uploadPost(
        makeUploadRequest(
          new File([VALID_JPEG_BYTES], 'orphan.jpg', { type: 'image/jpeg' })
        )
      );

      expect(res.status).toBe(500);
      expect(mockStorageDelete).toHaveBeenCalledWith('2026/12/orphan.jpg');
    });
  });

  describe('GET /api/files/[id]/preview and /download', () => {
    it('returns 401 when unauthenticated', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
        }),
      });

      const res = await previewGet(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/preview`),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(401);
      expect(mockDbSelect).not.toHaveBeenCalled();
    });

    it('returns 400 on malformed UUID before querying DB', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const res = await downloadGet(
        new NextRequest('http://localhost:3000/api/files/not-a-uuid/download'),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );

      expect(res.status).toBe(400);
      expect(mockDbSelect).not.toHaveBeenCalled();
    });

    it('returns 404 when file_assets record is missing', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([]);

      const res = await previewGet(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/preview`),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(404);
    });

    it('returns 503 when storage provider throws StorageDisconnectedError on preview', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([
        {
          id: VALID_FILE_ID,
          originalFilename: 'surat.pdf',
          mimeType: 'application/pdf',
          storageDriver: 'GDRIVE',
          storageKey: 'gdrive-file-123',
        },
      ]);
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'GDRIVE',
        downloadStream: vi
          .fn()
          .mockRejectedValue(
            new StorageDisconnectedError('Koneksi Google Drive terputus')
          ),
      });

      const res = await previewGet(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/preview`),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({
        error: 'Koneksi Google Drive terputus',
        code: 'STORAGE_DISCONNECTED',
      });
    });

    it('streams preview inline using asset.storageDriver with security headers', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([
        {
          id: VALID_FILE_ID,
          originalFilename: 'surat.pdf',
          mimeType: 'application/pdf',
          storageDriver: 'GDRIVE',
          storageKey: 'gdrive-file-123',
        },
      ]);

      const mockDownload = vi.fn().mockImplementation(async () => ({
        stream: new Response(new Uint8Array(VALID_MINIMAL_PDF)).body!,
        mimeType: 'application/pdf',
      }));
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'GDRIVE',
        downloadStream: mockDownload,
      });

      const res = await previewGet(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/preview`),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(200);
      expect(mockGetStorageProvider).toHaveBeenCalledWith('GDRIVE');
      expect(mockDownload).toHaveBeenCalledWith('gdrive-file-123');
      expect(res.headers.get('content-type')).toBe('application/pdf');
      // size unknown -> no Content-Length is invented
      expect(res.headers.get('content-length')).toBeNull();
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('private, no-store');
      expect(res.headers.get('content-disposition')).toBe(
        "inline; filename=\"surat.pdf\"; filename*=UTF-8''surat.pdf"
      );
      expect(Buffer.from(await res.arrayBuffer()).equals(VALID_MINIMAL_PDF)).toBe(
        true
      );
    });

    it('streams a real local file with Content-Length and the usual headers', async () => {
      const { LocalStorageProvider } = await import('@/lib/storage/local-provider');
      const { mkdtempSync, rmSync } = await import('node:fs');
      const { tmpdir } = await import('node:os');
      const { join } = await import('node:path');
      const dir = mkdtempSync(join(tmpdir(), 'earsip-stream-'));
      try {
        const provider = new LocalStorageProvider(dir);
        const uploaded = await provider.upload({
          buffer: VALID_MINIMAL_PDF,
          filename: 'surat.pdf',
          mimeType: 'application/pdf',
          subfolder: '2026/12',
        });
        mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
        mockSelectRows([
          {
            id: VALID_FILE_ID,
            originalFilename: 'surat.pdf',
            mimeType: 'application/pdf',
            storageDriver: 'LOCAL',
            storageKey: uploaded.storageKey,
          },
        ]);
        mockGetStorageProvider.mockReturnValueOnce(provider);

        const res = await previewGet(
          new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/preview`),
          { params: Promise.resolve({ id: VALID_FILE_ID }) }
        );

        expect(res.status).toBe(200);
        expect(res.body).toBeInstanceOf(ReadableStream);
        expect(res.headers.get('content-length')).toBe(String(VALID_MINIMAL_PDF.length));
        expect(res.headers.get('content-type')).toBe('application/pdf');
        expect(res.headers.get('x-content-type-options')).toBe('nosniff');
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(Buffer.from(await res.arrayBuffer()).equals(VALID_MINIMAL_PDF)).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('sanitizes Content-Disposition against CR/LF/quote header injection on download', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectRows([
        {
          id: VALID_FILE_ID,
          originalFilename: 'evil"\r\nX-Injected: yes;\nSK (1).pdf',
          mimeType: 'application/pdf',
          storageDriver: 'LOCAL',
          storageKey: '2026/12/evil.pdf',
        },
      ]);

      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'LOCAL',
        downloadStream: vi.fn().mockResolvedValue({
          stream: new Response(new Uint8Array(VALID_MINIMAL_PDF)).body!,
          size: VALID_MINIMAL_PDF.length,
        }),
      });

      const res = await downloadGet(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}/download`),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(200);
      expect(mockGetStorageProvider).toHaveBeenCalledWith('LOCAL');
      const disposition = res.headers.get('content-disposition') ?? '';
      expect(disposition.startsWith('attachment; ')).toBe(true);
      expect(disposition).not.toMatch(/[\r\n]/);
      expect(disposition).toContain('filename="evil_X-Injected: yes_SK (1).pdf"');
      expect(disposition).toContain("filename*=UTF-8''");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('cache-control')).toBe('private, no-store');
    });
  });

  describe('DELETE /api/files/[id]', () => {
    function mockUpdateClaim(rows: unknown[]) {
      const returning = vi.fn().mockResolvedValue(rows);
      const where = vi.fn().mockReturnValue({ returning });
      const set = vi.fn().mockReturnValue({ where });
      mockDbUpdate.mockReturnValueOnce({ set });
      return { set, where, returning };
    }

    function mockUpdateRevert() {
      const where = vi.fn().mockResolvedValue(undefined);
      const set = vi.fn().mockReturnValue({ where });
      mockDbUpdate.mockReturnValueOnce({ set });
      return { set, where };
    }

    it('returns 401 when unauthenticated and enforces ADMIN/STAF_TU', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
        }),
      });

      const res = await fileDelete(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(401);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN', 'STAF_TU']);
    });

    it('returns 400 on malformed UUID and 404 when asset does not exist', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const badRes = await fileDelete(
        new NextRequest('http://localhost:3000/api/files/bad-id', {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(badRes.status).toBe(400);
      expect(mockDbUpdate).not.toHaveBeenCalled();
      expect(mockDbSelect).not.toHaveBeenCalled();

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockUpdateClaim([]);
      mockSelectRows([]);
      const missingRes = await fileDelete(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );
      expect(missingRes.status).toBe(404);
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
    });

    it('reverts status to PENDING and returns 503 without deleting DB row when storage.delete throws StorageDisconnectedError', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockUpdateClaim([
        {
          id: VALID_FILE_ID,
          storageDriver: 'GDRIVE',
          storageKey: 'gdrive-pending-1',
        },
      ]);
      const revertCall = mockUpdateRevert();
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'GDRIVE',
        delete: vi
          .fn()
          .mockRejectedValue(
            new StorageDisconnectedError('Koneksi Google Drive terputus')
          ),
      });

      const res = await fileDelete(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(503);
      expect(revertCall.set).toHaveBeenCalledWith({ status: 'PENDING' });
      expect(mockDbDelete).not.toHaveBeenCalled();
    });

    it('claims atomically before storage.delete and returns 409 without calling storage.delete if concurrently attached', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const claimCall = mockUpdateClaim([]);
      mockSelectRows([{ id: VALID_FILE_ID }]);

      const res = await fileDelete(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(409);
      expect(claimCall.set).toHaveBeenCalledWith({ status: 'ORPHANED' });
      expect(mockGetStorageProvider).not.toHaveBeenCalled();
      expect(mockDbDelete).not.toHaveBeenCalled();
    });

    it('atomically claims PENDING row, deletes from storage, then removes DB row', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const claimCall = mockUpdateClaim([
        {
          id: VALID_FILE_ID,
          storageDriver: 'LOCAL',
          storageKey: '2026/12/pending.pdf',
        },
      ]);

      const mockStorageDelete = vi.fn().mockResolvedValue(undefined);
      mockGetStorageProvider.mockReturnValueOnce({
        driver: 'LOCAL',
        delete: mockStorageDelete,
      });

      const where = vi.fn().mockResolvedValue(undefined);
      mockDbDelete.mockReturnValueOnce({ where });

      const res = await fileDelete(
        new NextRequest(`http://localhost:3000/api/files/${VALID_FILE_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: VALID_FILE_ID }) }
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, id: VALID_FILE_ID });
      expect(claimCall.set).toHaveBeenCalledWith({ status: 'ORPHANED' });
      expect(mockGetStorageProvider).toHaveBeenCalledWith('LOCAL');
      expect(mockStorageDelete).toHaveBeenCalledWith('2026/12/pending.pdf');
      expect(mockDbDelete).toHaveBeenCalledTimes(1);
      expect(claimCall.where.mock.invocationCallOrder[0]).toBeLessThan(
        mockStorageDelete.mock.invocationCallOrder[0]
      );
      expect(mockStorageDelete.mock.invocationCallOrder[0]).toBeLessThan(
        mockDbDelete.mock.invocationCallOrder[0]
      );
    });
  });
});
