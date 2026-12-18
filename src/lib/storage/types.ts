import type { StorageDriver } from '@/db/schema';

export type StorageUploadInput = {
  buffer: Buffer;
  filename: string;
  mimeType: string;
  subfolder: string;
};

export type StorageUploadResult = {
  storageKey: string;
  storagePath: string;
};

export type StorageDownloadResult = {
  buffer: Buffer;
  mimeType?: string;
};

export type StorageDownloadStreamResult = {
  stream: ReadableStream<Uint8Array>;
  /** Byte length when the provider knows it up front. */
  size?: number;
  mimeType?: string;
};

export type StorageQuota = {
  connected: boolean;
  accountEmail: string | null;
  rootFolder: string;
  usedBytes: number;
  totalBytes: number;
  percent: number;
  lastSyncedAt: string | null;
};

export interface StorageProvider {
  readonly driver: StorageDriver;
  upload(input: StorageUploadInput): Promise<StorageUploadResult>;
  download(storageKey: string): Promise<StorageDownloadResult>;
  /** Streams the file without buffering it (preview/download of large files). */
  downloadStream(storageKey: string): Promise<StorageDownloadStreamResult>;
  delete(storageKey: string): Promise<void>;
  getQuota(): Promise<StorageQuota>;
}

/**
 * Thrown when Google Drive storage is requested while disconnected or missing valid credentials.
 */
export class StorageDisconnectedError extends Error {
  constructor(message = 'Koneksi Google Drive terputus') {
    super(message);
    this.name = 'StorageDisconnectedError';
  }
}
