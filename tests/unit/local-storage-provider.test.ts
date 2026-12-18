import { describe, it, expect, afterEach } from 'vitest';
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStorageProvider } from '@/lib/storage/local-provider';

describe('LocalStorageProvider', () => {
  const dirs: string[] = [];

  function createTempDir(prefix = 'earsip-storage-'): string {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  }

  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop();
      if (dir) {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('streams a stored file with size and mime type', async () => {
    const provider = new LocalStorageProvider(createTempDir());
    const payload = Buffer.from('%PDF-1.4 streamed content');
    const uploaded = await provider.upload({
      buffer: payload,
      filename: 'surat.pdf',
      mimeType: 'application/pdf',
      subfolder: '2026/12',
    });

    const result = await provider.downloadStream(uploaded.storageKey);
    expect(result.size).toBe(payload.length);
    expect(result.mimeType).toBe('application/pdf');
    expect(result.stream).toBeInstanceOf(ReadableStream);
    expect(Buffer.from(await new Response(result.stream).arrayBuffer()).equals(payload)).toBe(true);
    await expect(provider.downloadStream('2026/12/missing.pdf')).rejects.toThrow();
  });

  it('uploads, downloads, reports quota, and deletes a file cleanly', async () => {
    const dir = createTempDir();
    const provider = new LocalStorageProvider(dir);
    const payload = Buffer.from('%PDF-1.4 test content');
    const uploaded = await provider.upload({
      buffer: payload,
      filename: 'surat.pdf',
      mimeType: 'application/pdf',
      subfolder: '2026/12',
    });
    expect(uploaded.storagePath).toContain('/e-Arsip/2026/12/');

    const downloaded = await provider.download(uploaded.storageKey);
    expect(downloaded.buffer.equals(payload)).toBe(true);
    expect(downloaded.mimeType).toBe('application/pdf');

    const quota = await provider.getQuota();
    expect(quota.connected).toBe(true);
    expect(quota.rootFolder).toBe('/e-Arsip');
    expect(quota.usedBytes).toBeGreaterThanOrEqual(payload.length);
    expect(quota.totalBytes).toBe(15 * 1024 * 1024 * 1024);

    await provider.delete(uploaded.storageKey);
    await expect(provider.download(uploaded.storageKey)).rejects.toThrow();
  });

  it('sanitizes filenames while preserving safe extensions', async () => {
    const dir = createTempDir();
    const provider = new LocalStorageProvider(dir);
    const payload = Buffer.from('%PDF-1.4');

    const uploaded = await provider.upload({
      buffer: payload,
      filename: 'Surat Keputusan (Final) #1.pdf',
      mimeType: 'application/pdf',
      subfolder: '2026/12',
    });

    expect(uploaded.storageKey).toMatch(/^2026\/12\/[0-9a-f-]+-Surat_Keputusan__Final___1\.pdf$/);
    expect(uploaded.storagePath).toBe(`/e-Arsip/${uploaded.storageKey}`);
  });

  it('rejects path traversal in subfolder and filename during upload', async () => {
    const dir = createTempDir();
    const provider = new LocalStorageProvider(dir);
    const payload = Buffer.from('%PDF-1.4');

    const badSubfolders = [
      '../outside',
      '2026/../../outside',
      '..\\outside',
      '/etc/passwd',
      '\\Windows\\System32',
      'C:\\escape',
      '2026/./12',
      '2026\x00/12',
    ];

    for (const subfolder of badSubfolders) {
      await expect(
        provider.upload({
          buffer: payload,
          filename: 'surat.pdf',
          mimeType: 'application/pdf',
          subfolder,
        })
      ).rejects.toThrow();
    }

    const badFilenames = [
      '../../etc/passwd',
      '../secret.pdf',
      '..\\secret.pdf',
      '/etc/passwd',
      'sub/dir/file.pdf',
      'file\x00.pdf',
      '..',
      '.',
    ];

    for (const filename of badFilenames) {
      await expect(
        provider.upload({
          buffer: payload,
          filename,
          mimeType: 'application/pdf',
          subfolder: '2026/12',
        })
      ).rejects.toThrow();
    }
  });

  it('rejects path traversal and symlink escapes during download and delete', async () => {
    const dir = createTempDir();
    const outsideDir = createTempDir('earsip-outside-');
    const outsideFile = join(outsideDir, 'secret.txt');
    writeFileSync(outsideFile, 'top-secret');

    const symlinkPath = join(dir, 'escape-link.txt');
    symlinkSync(outsideFile, symlinkPath);

    const provider = new LocalStorageProvider(dir);

    const badKeys = [
      '',
      '.',
      '..',
      '../secret.txt',
      '2026/../../secret.txt',
      '..\\secret.txt',
      '/etc/passwd',
      'C:\\secret.txt',
      '2026/\x00file.pdf',
      'escape-link.txt',
    ];

    for (const key of badKeys) {
      await expect(provider.download(key)).rejects.toThrow();
      await expect(provider.delete(key)).rejects.toThrow();
    }

    expect(existsSync(outsideFile)).toBe(true);
  });

  it('reports zero usage gracefully when base directory does not exist yet', async () => {
    const parent = createTempDir();
    const nonExistentBase = join(parent, 'nested-storage');
    const provider = new LocalStorageProvider(nonExistentBase, 1024);

    const quota = await provider.getQuota();
    expect(quota.connected).toBe(true);
    expect(quota.usedBytes).toBe(0);
    expect(quota.totalBytes).toBe(1024);
    expect(quota.percent).toBe(0);
  });
});
