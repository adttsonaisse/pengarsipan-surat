import { describe, it, expect } from 'vitest';
import { summarizeUploadBatch } from '@/components/upload/batch-summary';

describe('summarizeUploadBatch', () => {
  it('formats exact batch summary string from PRD AC-003.5', () => {
    const summary = summarizeUploadBatch([
      { status: 'success' },
      { status: 'compressing' },
      { status: 'error' },
      { status: 'error' },
    ]);
    expect(summary).toBe('1 berhasil · 1 diproses · 2 gagal');
  });

  it('omits zero-count segments cleanly', () => {
    expect(
      summarizeUploadBatch([{ status: 'success' }, { status: 'success' }])
    ).toBe('2 berhasil');
  });

  it('counts uploading and selected items under diproses and returns empty string for empty queue', () => {
    expect(
      summarizeUploadBatch([
        { status: 'uploading' },
        { status: 'selected' },
        { status: 'error' },
      ])
    ).toBe('2 diproses · 1 gagal');
    expect(summarizeUploadBatch([])).toBe('');
  });
});
