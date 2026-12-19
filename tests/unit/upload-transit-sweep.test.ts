import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockList = vi.fn();
const mockDel = vi.fn(async () => {});
vi.mock('@vercel/blob', () => ({
  list: (...a: unknown[]) => mockList(...a),
  del: (...a: unknown[]) => mockDel(...(a as [])),
}));

import { sweepTransitBlobs } from '@/lib/upload/sweep-transit-blobs';
import { buildTransitPathname } from '@/components/upload/upload-file';
import { getBlobStoreId } from '@/lib/upload/config';

const NOW = new Date('2026-12-19T12:00:00Z');
const blob = (url: string, ageMin: number) => ({
  url,
  pathname: url,
  uploadedAt: new Date(NOW.getTime() - ageMin * 60_000),
});

describe('sweepTransitBlobs', () => {
  beforeEach(() => {
    mockList.mockReset();
    mockDel.mockClear();
    process.env.BLOB_READ_WRITE_TOKEN = 'vercel_blob_rw_abc_secret';
  });
  afterEach(() => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
  });

  it('is a no-op without a Blob token', async () => {
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(await sweepTransitBlobs(NOW)).toEqual({ blobsSwept: 0 });
    expect(mockList).not.toHaveBeenCalled();
  });

  it('paginates and deletes only blobs older than 2 hours', async () => {
    mockList
      .mockResolvedValueOnce({
        blobs: [blob('old1', 180), blob('fresh1', 30)],
        hasMore: true,
        cursor: 'c1',
      })
      .mockResolvedValueOnce({ blobs: [blob('old2', 121), blob('edge', 119)], hasMore: false });
    expect(await sweepTransitBlobs(NOW)).toEqual({ blobsSwept: 2 });
    expect(mockList).toHaveBeenNthCalledWith(1, { prefix: 'uploads/', cursor: undefined });
    expect(mockList).toHaveBeenNthCalledWith(2, { prefix: 'uploads/', cursor: 'c1' });
    expect(mockDel).toHaveBeenCalledWith(['old1']);
    expect(mockDel).toHaveBeenCalledWith(['old2']);
  });

  it('keeps paginating when a delete fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockList
      .mockResolvedValueOnce({ blobs: [blob('old1', 180)], hasMore: true, cursor: 'c1' })
      .mockResolvedValueOnce({ blobs: [blob('old2', 180)], hasMore: false });
    mockDel.mockRejectedValueOnce(new Error('del failed'));
    expect(await sweepTransitBlobs(NOW)).toEqual({ blobsSwept: 1 });
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockDel).toHaveBeenCalledWith(['old2']);
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });

  it('logs and returns what it swept when the store errors', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockList.mockRejectedValue(new Error('down'));
    expect(await sweepTransitBlobs(NOW)).toEqual({ blobsSwept: 0 });
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
});

describe('transport helpers', () => {
  it('builds a transit pathname without the user filename', () => {
    expect(
      buildTransitPathname('u1', { name: 'Surat Rahasia.PDF', type: 'application/pdf' }, 'uuid-1')
    ).toBe('uploads/u1/uuid-1.pdf');
    expect(buildTransitPathname('u1', { name: 'a.jpeg', type: '' }, 'x')).toBe('uploads/u1/x.jpg');
  });

  it('parses the store id from the token', () => {
    expect(getBlobStoreId('vercel_blob_rw_AbC123_sec')).toBe('abc123');
    expect(getBlobStoreId('garbage')).toBeNull();
    expect(getBlobStoreId('')).toBeNull();
  });
});
