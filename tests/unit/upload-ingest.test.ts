import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { eq } from 'drizzle-orm';
import { fileAssets, users } from '@/db/schema';
import type { SessionUser } from '@/lib/auth/session';

const mockDel = vi.fn(async () => {});
const mockRequireApiSession = vi.fn();
const mockGetStorageProvider = vi.fn();
const mockHandleUpload = vi.fn();

vi.mock('@vercel/blob', () => ({ del: (...a: unknown[]) => mockDel(...(a as [])) }));
vi.mock('@vercel/blob/client', () => ({
  handleUpload: (...a: unknown[]) => mockHandleUpload(...a),
}));
vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...a: unknown[]) => mockRequireApiSession(...a),
}));
vi.mock('@/lib/storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/storage')>('@/lib/storage');
  return { ...actual, getStorageProvider: (...a: unknown[]) => mockGetStorageProvider(...a) };
});
vi.mock('@/db', async () => {
  const { createTestDb } = await import('../support/test-db');
  const ctx = await createTestDb();
  return { db: ctx.db };
});

import { db } from '@/db';
import { POST as uploadPost } from '@/app/api/uploads/route';
import { POST as tokenPost } from '@/app/api/uploads/blob-token/route';
import { getCurrentMonthSubfolder, isAllowedBlobUrl } from '@/lib/upload/ingest';

const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF');
const STORE = 'abc123';
const TOKEN = `vercel_blob_rw_${STORE}_secretsecret`;
const NAME = '0b6f1c2e-1111-4222-8333-444455556666-Xy12AbCd.pdf';
let BLOB_URL = '';
let USER_ID = '';
const blobUrlFor = (uid: string, host = `${STORE}.public.blob.vercel-storage.com`) =>
  `https://${host}/uploads/${uid}/${NAME}`;

const STAF: SessionUser = {
  id: '',
  fullName: 'Rina',
  email: 'rina@example.test',
  jobTitle: 'Staf',
  role: 'STAF_TU',
  departmentId: null,
};

function jsonReq(body: unknown) {
  return new NextRequest('http://localhost:3000/api/uploads', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function fakeStorage(over: Record<string, unknown> = {}) {
  const upload = vi.fn(async (...args: [{ buffer: Buffer }]) => (void args, { storageKey: 'k1', storagePath: '2026/12/scan.pdf' }));
  const storage = { driver: 'LOCAL', upload, delete: vi.fn(async () => {}), ...over };
  mockGetStorageProvider.mockReturnValue(storage);
  return storage;
}

function stubFetch(bytes: Buffer, init: ResponseInit = {}) {
  const fn = vi.fn(
    async () =>
      new Response(new Uint8Array(bytes), {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
        ...init,
      })
  );
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('blob ingest via POST /api/uploads', () => {
  beforeEach(async () => {
    mockDel.mockClear();
    mockRequireApiSession.mockReset();
    mockGetStorageProvider.mockReset();
    mockHandleUpload.mockReset();
    process.env.UPLOAD_TRANSPORT = 'blob';
    process.env.PDF_COMPRESSION = 'off';
    process.env.BLOB_READ_WRITE_TOKEN = TOKEN;
    const [u] = await db
      .insert(users)
      .values({
        fullName: 'Rina',
        email: `r${Math.random()}@example.test`,
        passwordHash: 'x',
        jobTitle: 'Staf',
        role: 'STAF_TU',
      })
      .returning();
    USER_ID = u!.id;
    BLOB_URL = blobUrlFor(USER_ID);
    mockRequireApiSession.mockResolvedValue({ user: { ...STAF, id: u!.id } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.UPLOAD_TRANSPORT;
    delete process.env.PDF_COMPRESSION;
    delete process.env.BLOB_READ_WRITE_TOKEN;
  });

  it('rejects a non-blob host with 400 and never fetches', async () => {
    const fetchFn = stubFetch(PDF);
    const res = await uploadPost(
      jsonReq({ blobUrl: 'https://evil.example.com/x.pdf', originalFilename: 'x.pdf' })
    );
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('URL unggahan tidak valid');
    expect(fetchFn).not.toHaveBeenCalled();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('SSRF/ownership guard: exact store host, https, own prefix only', () => {
    const ok = (u: string) => isAllowedBlobUrl(u, STORE, USER_ID);
    expect(ok(BLOB_URL)).toBe(true);
    expect(ok(BLOB_URL.replace('https:', 'http:'))).toBe(false);
    expect(ok(blobUrlFor(USER_ID, 'other.public.blob.vercel-storage.com'))).toBe(false);
    expect(ok(blobUrlFor(USER_ID, `${STORE}.public.blob.vercel-storage.com.evil.com`))).toBe(false);
    expect(ok(`https://evil.com/.public.blob.vercel-storage.com/uploads/${USER_ID}/x.pdf`)).toBe(false);
    expect(ok(blobUrlFor('other-user'))).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/a/b.pdf`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/other/${USER_ID}/x.pdf`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/..%2Fother%2Ff.pdf`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/${NAME.replace('.pdf', '%2E.pdf')}`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/report.pdf`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com:444/uploads/${USER_ID}/${NAME}`)).toBe(false);
    expect(ok(`https://user:pw@${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/${NAME}`)).toBe(false);
    expect(ok(`https://${STORE}.public.blob.vercel-storage.com/uploads/${USER_ID}/0b6f1c2e-1111-4222-8333-444455556666.jpg`)).toBe(true);
    expect(ok('not a url')).toBe(false);
  });

  it('rejects a blob from another store or another user prefix with 400, no fetch, no del', async () => {
    const fetchFn = stubFetch(PDF);
    for (const url of [
      blobUrlFor(USER_ID, 'other.public.blob.vercel-storage.com'),
      blobUrlFor('someone-else'),
    ]) {
      const res = await uploadPost(jsonReq({ blobUrl: url, originalFilename: 'x.pdf' }));
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe('URL unggahan tidak valid');
    }
    expect(fetchFn).not.toHaveBeenCalled();
    expect(mockDel).not.toHaveBeenCalled();
  });

  it('returns a generic 500 when the Blob token is missing in blob mode', async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    const fetchFn = stubFetch(PDF);
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'x.pdf' }));
    expect(res.status).toBe(500);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('stores a valid blob via storage, inserts PENDING row and deletes the blob', async () => {
    const storage = fakeStorage();
    stubFetch(PDF);
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'scan.pdf' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.fileAsset.isCompressed).toBe(false);
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(mockDel).toHaveBeenCalledTimes(1);
    expect(mockDel).toHaveBeenCalledWith(new URL(BLOB_URL).href);
    const [row] = await db.select().from(fileAssets).where(eq(fileAssets.id, body.fileAsset.id));
    expect(row?.status).toBe('PENDING');
  });

  it('deletes the blob even when storage upload throws', async () => {
    fakeStorage({
      upload: vi.fn(async () => {
        throw new Error('boom');
      }),
    });
    stubFetch(PDF);
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'scan.pdf' }));
    expect(res.status).toBe(500);
    expect(mockDel).toHaveBeenCalledTimes(1);
  });

  it('rejects spoofed .pdf bytes with the format error and still deletes the blob', async () => {
    fakeStorage();
    stubFetch(Buffer.from('MZ not a pdf at all'));
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'fake.pdf' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('Format tidak didukung, hanya PDF atau JPG');
    expect(mockDel).toHaveBeenCalledTimes(1);
  });

  it('PDF_COMPRESSION=off stores the exact input bytes uncompressed', async () => {
    const storage = fakeStorage();
    stubFetch(PDF);
    await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'scan.pdf' }));
    const arg = storage.upload.mock.calls[0]![0];
    expect(Buffer.compare(arg.buffer, PDF)).toBe(0);
  });

  it('caps the fetched size, returns the size-limit error and deletes the blob', async () => {
    fakeStorage();
    const big = Buffer.concat([PDF, Buffer.alloc(26 * 1024 * 1024)]);
    stubFetch(big);
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'big.pdf' }));
    expect(res.status).toBe(413);
    expect((await res.json()).error).toBe('Ukuran terlalu besar, maks. 25 MB');
    expect(mockDel).toHaveBeenCalledTimes(1);
  });

  it('rejects the JSON blob path with 400 when transport is not blob', async () => {
    process.env.UPLOAD_TRANSPORT = 'multipart';
    const fetchFn = stubFetch(PDF);
    const res = await uploadPost(jsonReq({ blobUrl: BLOB_URL, originalFilename: 'scan.pdf' }));
    expect(res.status).toBe(400);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(mockDel).not.toHaveBeenCalled();
  });
});

const NAME_PLAIN = '0b6f1c2e-1111-4222-8333-444455556666.pdf';

describe('POST /api/uploads/blob-token', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockHandleUpload.mockReset();
    process.env.UPLOAD_TRANSPORT = 'blob';
  });
  afterEach(() => {
    delete process.env.UPLOAD_TRANSPORT;
  });

  function tokenReq(pathname = `uploads/u1/${NAME_PLAIN}`) {
    return new NextRequest('http://localhost:3000/api/uploads/blob-token', {
      method: 'POST',
      body: JSON.stringify({ type: 'blob.generate-client-token', payload: { pathname } }),
    });
  }

  function echoHandleUpload() {
    mockHandleUpload.mockImplementation(async (opts: {
      body: { payload: { pathname: string } };
      onBeforeGenerateToken: (p: string, c: string | null, m: boolean) => Promise<unknown>;
      onUploadCompleted?: unknown;
    }) => {
      expect(opts.onUploadCompleted).toBeUndefined();
      const cfg = await opts.onBeforeGenerateToken(opts.body.payload.pathname, null, false);
      return { type: 'blob.generate-client-token', clientToken: JSON.stringify(cfg) };
    });
  }

  it('returns 401 without a session', async () => {
    mockRequireApiSession.mockResolvedValue({
      response: new Response(JSON.stringify({ error: 'x' }), { status: 401 }),
    });
    const res = await tokenPost(tokenReq());
    expect(res.status).toBe(401);
    expect(mockHandleUpload).not.toHaveBeenCalled();
  });

  it('returns 403 for BAGIAN', async () => {
    mockRequireApiSession.mockResolvedValue({
      response: new Response(JSON.stringify({ error: 'x' }), { status: 403 }),
    });
    const res = await tokenPost(tokenReq());
    expect(res.status).toBe(403);
    expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN', 'STAF_TU']);
  });

  it('issues a token restricted to PDF/JPEG with the settings size cap and random suffix', async () => {
    mockRequireApiSession.mockResolvedValue({ user: { ...STAF, id: 'u1' } });
    echoHandleUpload();
    const res = await tokenPost(tokenReq());
    expect(res.status).toBe(200);
    const cfg = JSON.parse((await res.json()).clientToken);
    expect(cfg.allowedContentTypes).toEqual(['application/pdf', 'image/jpeg']);
    expect(cfg.maximumSizeInBytes).toBe(25 * 1024 * 1024);
    expect(cfg.addRandomSuffix).toBe(true);
  });

  it("rejects pathnames outside the caller's uploads/<userId>/ prefix", async () => {
    mockRequireApiSession.mockResolvedValue({ user: { ...STAF, id: 'u1' } });
    echoHandleUpload();
    for (const p of [
      `uploads/u2/${NAME_PLAIN}`,
      `other/u1/${NAME_PLAIN}`,
      'uploads/u1/',
      'uploads/u1/a.pdf',
      `uploads/u1/sub/${NAME_PLAIN}`,
      `uploads/u1/../u2/${NAME_PLAIN}`,
    ]) {
      const res = await tokenPost(tokenReq(p));
      expect(res.status).toBe(400);
    }
  });

  it('only serves token generation, and only in blob transport', async () => {
    mockRequireApiSession.mockResolvedValue({ user: { ...STAF, id: 'u1' } });
    const completed = new NextRequest('http://localhost:3000/api/uploads/blob-token', {
      method: 'POST',
      body: JSON.stringify({ type: 'blob.upload-completed', payload: {} }),
    });
    expect((await tokenPost(completed)).status).toBe(400);
    process.env.UPLOAD_TRANSPORT = 'multipart';
    expect((await tokenPost(tokenReq())).status).toBe(400);
    expect(mockHandleUpload).not.toHaveBeenCalled();
  });
});

describe('getCurrentMonthSubfolder', () => {
  it('buckets uploads by Jakarta month (00:30 WIB on the 1st is the new month)', () => {
    expect(getCurrentMonthSubfolder(new Date('2026-12-31T17:30:00Z'))).toBe('2027/01');
    expect(getCurrentMonthSubfolder(new Date('2026-12-18T03:00:00Z'))).toBe('2026/12');
  });
});
