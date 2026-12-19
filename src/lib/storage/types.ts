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
