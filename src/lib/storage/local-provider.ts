import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import {
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  unlink,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import {
  parseSafeStorageKey,
  parseSafeSubfolder,
  sanitizeStorageFilename,
} from './path-utils';
import type {
  StorageDownloadResult,
  StorageDownloadStreamResult,
  StorageProvider,
  StorageQuota,
  StorageUploadInput,
  StorageUploadResult,
} from './types';

const DEFAULT_LOCAL_STORAGE_DIR = './.local-storage';
const DEFAULT_QUOTA_BYTES = 15 * 1024 * 1024 * 1024;
const ROOT_DISPLAY_FOLDER = '/e-Arsip';

function resolveDefaultQuotaBytes(): number {
  const raw = process.env.LOCAL_STORAGE_QUOTA_BYTES?.trim();
  if (!raw) {
    return DEFAULT_QUOTA_BYTES;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_QUOTA_BYTES;
}

function inferMimeType(filename: string): string | undefined {
  const ext = path.extname(filename).toLowerCase();
  switch (ext) {
    case '.pdf':
      return 'application/pdf';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.zip':
      return 'application/zip';
    case '.json':
      return 'application/json';
    default:
      return undefined;
  }
}

async function computeDirectoryBytes(dirPath: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dirPath, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return 0;
    }
    throw error;
  }

  let total = 0;
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await computeDirectoryBytes(fullPath);
    } else if (entry.isFile()) {
      const stats = await lstat(fullPath);
      total += stats.size;
    }
  }
  return total;
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === code;
}

function isWithinResolvedBase(resolvedBase: string, resolvedTarget: string): boolean {
  const rel = path.relative(resolvedBase, resolvedTarget);
  return (
    rel !== '' &&
    rel !== '.' &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

/**
 * Local filesystem StorageProvider implementation for development and automated tests.
 */
export class LocalStorageProvider implements StorageProvider {
  readonly driver = 'LOCAL' as const;
  private readonly baseDir: string;
  private readonly totalQuotaBytes: number;

  constructor(
    baseDir = process.env.LOCAL_STORAGE_DIR?.trim() || DEFAULT_LOCAL_STORAGE_DIR,
    totalQuotaBytes = resolveDefaultQuotaBytes()
  ) {
    this.baseDir = path.resolve(/* turbopackIgnore: true */ baseDir);
    this.totalQuotaBytes = totalQuotaBytes;
  }

  private resolveTarget(segments: string[], requireStrictlyInside: boolean): string {
    const targetPath = path.resolve(this.baseDir, ...segments);
    if (requireStrictlyInside) {
      if (!isWithinResolvedBase(this.baseDir, targetPath)) {
        throw new Error('Path penyimpanan keluar dari direktori dasar');
      }
    } else if (targetPath !== this.baseDir && !isWithinResolvedBase(this.baseDir, targetPath)) {
      throw new Error('Path penyimpanan keluar dari direktori dasar');
    }
    return targetPath;
  }

  private async assertNoSymlinkEscape(segments: string[]): Promise<void> {
    let realBase: string | null = null;
    try {
      const baseStats = await lstat(this.baseDir);
      if (baseStats.isSymbolicLink()) {
        throw new Error('Direktori dasar penyimpanan tidak boleh berupa symlink');
      }
      realBase = await realpath(this.baseDir);
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) {
        return;
      }
      throw error;
    }

    let currentPath = this.baseDir;
    for (const segment of segments) {
      currentPath = path.join(currentPath, segment);
      try {
        const stats = await lstat(currentPath);
        if (stats.isSymbolicLink()) {
          throw new Error('Symlink tidak diizinkan dalam path penyimpanan');
        }
        const realCurrent = await realpath(currentPath);
        if (realBase && !isWithinResolvedBase(realBase, realCurrent)) {
          throw new Error('Path penyimpanan keluar dari direktori dasar');
        }
      } catch (error) {
        if (isErrnoCode(error, 'ENOENT')) {
          break;
        }
        throw error;
      }
    }
  }

  async upload(input: StorageUploadInput): Promise<StorageUploadResult> {
    const subfolderSegments = parseSafeSubfolder(input.subfolder);
    const sanitizedName = sanitizeStorageFilename(input.filename);
    const storedFilename = `${randomUUID()}-${sanitizedName}`;
    const allSegments = [...subfolderSegments, storedFilename];

    const targetDir = this.resolveTarget(subfolderSegments, subfolderSegments.length > 0);
    const targetFile = this.resolveTarget(allSegments, true);

    await this.assertNoSymlinkEscape(allSegments);
    await mkdir(targetDir, { recursive: true });
    await this.assertNoSymlinkEscape(allSegments);
    await writeFile(targetFile, input.buffer);

    const storageKey = allSegments.join('/');
    return {
      storageKey,
      storagePath: `${ROOT_DISPLAY_FOLDER}/${storageKey}`,
    };
  }

  async download(storageKey: string): Promise<StorageDownloadResult> {
    const segments = parseSafeStorageKey(storageKey);
    const targetFile = this.resolveTarget(segments, true);

    await this.assertNoSymlinkEscape(segments);
    const stats = await lstat(targetFile);
    if (!stats.isFile()) {
      throw new Error('Objek penyimpanan bukan file reguler');
    }

    const buffer = await readFile(targetFile);
    const mimeType = inferMimeType(segments[segments.length - 1]);
    return mimeType ? { buffer, mimeType } : { buffer };
  }

  async downloadStream(
    storageKey: string
  ): Promise<StorageDownloadStreamResult> {
    const segments = parseSafeStorageKey(storageKey);
    const targetFile = this.resolveTarget(segments, true);

    await this.assertNoSymlinkEscape(segments);
    const stats = await lstat(targetFile);
    if (!stats.isFile()) {
      throw new Error('Objek penyimpanan bukan file reguler');
    }

    const stream = Readable.toWeb(
      createReadStream(targetFile)
    ) as unknown as ReadableStream<Uint8Array>;
    const mimeType = inferMimeType(segments[segments.length - 1]);
    return mimeType
      ? { stream, size: stats.size, mimeType }
      : { stream, size: stats.size };
  }

  async delete(storageKey: string): Promise<void> {
    const segments = parseSafeStorageKey(storageKey);
    const targetFile = this.resolveTarget(segments, true);

    await this.assertNoSymlinkEscape(segments);
    try {
      await unlink(targetFile);
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) {
        return;
      }
      throw error;
    }
  }

  async getQuota(): Promise<StorageQuota> {
    const usedBytes = await computeDirectoryBytes(this.baseDir);
    const percent =
      this.totalQuotaBytes > 0
        ? Math.min(100, Math.round((usedBytes / this.totalQuotaBytes) * 10000) / 100)
        : 0;

    return {
      connected: true,
      accountEmail: null,
      rootFolder: ROOT_DISPLAY_FOLDER,
      usedBytes,
      totalBytes: this.totalQuotaBytes,
      percent,
      lastSyncedAt: new Date().toISOString(),
    };
  }
}
