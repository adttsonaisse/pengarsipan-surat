import type { StorageDriver } from '@/db/schema';
import { GDriveStorageProvider } from './gdrive-provider';
import { LocalStorageProvider } from './local-provider';
import type { StorageProvider } from './types';

export { GDriveStorageProvider } from './gdrive-provider';
export { LocalStorageProvider } from './local-provider';
export {
  StorageDisconnectedError,
  type StorageDownloadResult,
  type StorageProvider,
  type StorageQuota,
  type StorageUploadInput,
  type StorageUploadResult,
} from './types';

/**
 * Returns a StorageProvider for the explicit driver override or `STORAGE_DRIVER` (`local` or `gdrive`).
 */
export function getStorageProvider(
  driverOverride?: StorageDriver
): StorageProvider {
  const driver = (
    driverOverride ?? (process.env.STORAGE_DRIVER?.trim() || 'local')
  ).toLowerCase();

  switch (driver) {
    case 'local':
      return new LocalStorageProvider();
    case 'gdrive':
      return new GDriveStorageProvider();
    default:
      throw new Error(`Unsupported STORAGE_DRIVER: ${driver}`);
  }
}
