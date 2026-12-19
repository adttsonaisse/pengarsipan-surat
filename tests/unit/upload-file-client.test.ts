import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockPut = vi.fn();
vi.mock('@vercel/blob/client', () => ({ put: (...a: unknown[]) => mockPut(...a) }));

import {
  BlobContentTypeNotAllowedError,
  BlobFileTooLargeError,
  BlobRequestAbortedError,
} from '@vercel/blob';
import { uploadFile } from '@/components/upload/upload-file';

const file = new File([new Uint8Array([1, 2, 3])], 'Surat.pdf', { type: 'application/pdf' });
const opts = { transport: 'blob' as const, userId: 'u1', maxUploadSizeMb: 25 };

describe('uploadFile (blob transport)', () => {
  const fetchFn = vi.fn();
  beforeEach(() => {
    mockPut.mockReset();
    fetchFn.mockReset();
    vi.stubGlobal('fetch', fetchFn);
  });
  afterEach(() => vi.unstubAllGlobals());

  const tokenOk = () =>
    fetchFn.mockResolvedValueOnce(Response.json({ clientToken: 'tok' }));

  it('returns the token route response as-is when it is not ok (401 keeps its mapping)', async () => {
    const res401 = new Response(JSON.stringify({ error: 'Sesi' }), { status: 401 });
    fetchFn.mockResolvedValueOnce(res401);
    const res = await uploadFile(file, opts);
    expect(res).toBe(res401);
    expect(mockPut).not.toHaveBeenCalled();
    const body = JSON.parse(fetchFn.mock.calls[0]![1].body);
    expect(body.type).toBe('blob.generate-client-token');
    expect(body.payload).toMatchObject({ multipart: false, clientPayload: null });
    expect(body.payload.pathname).toMatch(/^uploads\/u1\/[0-9a-f-]{36}\.pdf$/);
  });

  it('maps an abort during put to a DOMException AbortError', async () => {
    tokenOk();
    mockPut.mockRejectedValue(new BlobRequestAbortedError());
    await expect(uploadFile(file, opts)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('maps a Blob size rejection to a 413 FILE_TOO_LARGE response', async () => {
    tokenOk();
    mockPut.mockRejectedValue(new BlobFileTooLargeError('25 MB'));
    const res = await uploadFile(file, opts);
    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({
      error: 'Ukuran terlalu besar, maks. 25 MB',
      code: 'FILE_TOO_LARGE',
    });
  });

  it('maps a content-type rejection to 400 INVALID_FORMAT', async () => {
    tokenOk();
    mockPut.mockRejectedValue(new BlobContentTypeNotAllowedError('x'));
    const res = await uploadFile(file, opts);
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('INVALID_FORMAT');
  });

  it('normalizes image/pjpeg to image/jpeg and posts the blob url as JSON', async () => {
    tokenOk();
    mockPut.mockResolvedValue({ url: 'https://s.public.blob.vercel-storage.com/uploads/u1/x.jpg' });
    fetchFn.mockResolvedValueOnce(new Response('{}', { status: 201 }));
    const jpg = new File([new Uint8Array([1])], 'a.jpg', { type: 'image/pjpeg' });
    const res = await uploadFile(jpg, opts);
    expect(res.status).toBe(201);
    expect(mockPut.mock.calls[0]![2]).toMatchObject({ contentType: 'image/jpeg', token: 'tok' });
    const [url, init] = fetchFn.mock.calls[1]!;
    expect(url).toBe('/api/uploads');
    expect(JSON.parse(init.body)).toEqual({
      blobUrl: 'https://s.public.blob.vercel-storage.com/uploads/u1/x.jpg',
      originalFilename: 'a.jpg',
    });
  });
});
