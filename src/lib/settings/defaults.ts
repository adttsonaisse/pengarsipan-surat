import type { BackupFrequency } from '@/db/schema';

/** Fallback values used when the `system_settings` row is absent (UI, scheduler and seed/bootstrap agree on these). */
export const DEFAULT_SETTINGS_ID = 'default';
export const DEFAULT_MAX_UPLOAD_SIZE_MB = 25;
export const DEFAULT_AUTO_BACKUP_ENABLED = true;
export const DEFAULT_BACKUP_FREQUENCY: BackupFrequency = 'DAILY';
export const DEFAULT_BACKUP_TIME = '02:00';
export const DEFAULT_GDRIVE_ROOT_FOLDER = '/e-Arsip';
