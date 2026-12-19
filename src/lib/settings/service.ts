import { eq } from 'drizzle-orm';
import { db } from '@/db';
import {
  DEFAULT_AI_DATE_PROMPT,
  systemSettings,
  type BackupFrequency,
} from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import {
  updateSettingsSchema,
  type UpdateSettingsInput,
} from './validation';

const DEFAULT_SETTINGS_ID = 'default';
const DEFAULT_MAX_UPLOAD_SIZE_MB = 25;
const DEFAULT_AUTO_BACKUP_ENABLED = true;
const DEFAULT_BACKUP_FREQUENCY: BackupFrequency = 'DAILY';
const DEFAULT_BACKUP_TIME = '02:00';
const DEFAULT_GDRIVE_ROOT_FOLDER = '/e-Arsip';

export type SystemSettingsDto = {
  id: string;
  maxUploadSizeMb: number;
  aiDatePrompt: string;
  defaultAiDatePrompt: string;
  aiEnabled: boolean;
  autoBackupEnabled: boolean;
  backupFrequency: BackupFrequency;
  backupTime: string;
  gdriveConnected: boolean;
  gdriveAccountEmail: string | null;
  gdriveRootFolder: string;
  gdriveTokenExpiresAt: string | null;
  gdriveQuotaUsedBytes: number | null;
  gdriveQuotaTotalBytes: number | null;
  gdriveLastSyncedAt: string | null;
  updatedAt: string;
};

/**
 * Error thrown when settings payload fails validation rules.
 */
export class SettingsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SettingsValidationError';
  }
}

/**
 * Maps settings domain errors to HTTP status codes and safe messages.
 */
export function getSettingsErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof SettingsValidationError) {
    return { status: 400, message: error.message };
  }
  return null;
}

const SAFE_SETTINGS_COLUMNS = {
  id: systemSettings.id,
  maxUploadSizeMb: systemSettings.maxUploadSizeMb,
  aiDatePrompt: systemSettings.aiDatePrompt,
  aiEnabled: systemSettings.aiEnabled,
  autoBackupEnabled: systemSettings.autoBackupEnabled,
  backupFrequency: systemSettings.backupFrequency,
  backupTime: systemSettings.backupTime,
  gdriveConnected: systemSettings.gdriveConnected,
  gdriveAccountEmail: systemSettings.gdriveAccountEmail,
  gdriveRootFolder: systemSettings.gdriveRootFolder,
  gdriveTokenExpiresAt: systemSettings.gdriveTokenExpiresAt,
  gdriveQuotaUsedBytes: systemSettings.gdriveQuotaUsedBytes,
  gdriveQuotaTotalBytes: systemSettings.gdriveQuotaTotalBytes,
  gdriveLastSyncedAt: systemSettings.gdriveLastSyncedAt,
  updatedAt: systemSettings.updatedAt,
};

type SafeSettingsRow = {
  id: string;
  maxUploadSizeMb: number;
  aiDatePrompt: string;
  aiEnabled: boolean;
  autoBackupEnabled: boolean;
  backupFrequency: BackupFrequency;
  backupTime: string;
  gdriveConnected: boolean;
  gdriveAccountEmail: string | null;
  gdriveRootFolder: string;
  gdriveTokenExpiresAt: Date | string | null;
  gdriveQuotaUsedBytes: number | null;
  gdriveQuotaTotalBytes: number | null;
  gdriveLastSyncedAt: Date | string | null;
  updatedAt: Date | string;
};

function toIsoStringOrNull(
  value: Date | string | null | undefined
): string | null {
  if (!value) {
    return null;
  }
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function toSystemSettingsDto(row?: SafeSettingsRow): SystemSettingsDto {
  return {
    id: row?.id ?? DEFAULT_SETTINGS_ID,
    maxUploadSizeMb: row?.maxUploadSizeMb ?? DEFAULT_MAX_UPLOAD_SIZE_MB,
    aiDatePrompt: row?.aiDatePrompt ?? DEFAULT_AI_DATE_PROMPT,
    defaultAiDatePrompt: DEFAULT_AI_DATE_PROMPT,
    aiEnabled: row?.aiEnabled ?? false,
    autoBackupEnabled: row?.autoBackupEnabled ?? DEFAULT_AUTO_BACKUP_ENABLED,
    backupFrequency: row?.backupFrequency ?? DEFAULT_BACKUP_FREQUENCY,
    backupTime: row?.backupTime ?? DEFAULT_BACKUP_TIME,
    gdriveConnected: row?.gdriveConnected ?? false,
    gdriveAccountEmail: row?.gdriveAccountEmail ?? null,
    gdriveRootFolder: row?.gdriveRootFolder ?? DEFAULT_GDRIVE_ROOT_FOLDER,
    gdriveTokenExpiresAt: toIsoStringOrNull(row?.gdriveTokenExpiresAt),
    gdriveQuotaUsedBytes: row?.gdriveQuotaUsedBytes ?? null,
    gdriveQuotaTotalBytes: row?.gdriveQuotaTotalBytes ?? null,
    gdriveLastSyncedAt: toIsoStringOrNull(row?.gdriveLastSyncedAt),
    updatedAt: toIsoStringOrNull(row?.updatedAt) ?? new Date().toISOString(),
  };
}

/**
 * Fetches the sanitized system settings DTO without exposing encrypted OAuth tokens.
 */
export async function getSystemSettings(): Promise<SystemSettingsDto> {
  const [row] = await db
    .select(SAFE_SETTINGS_COLUMNS)
    .from(systemSettings)
    .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
    .limit(1);

  return toSystemSettingsDto(row);
}

/**
 * Validates and persists system settings (`default` row) and logs `SETTINGS_UPDATED` atomically.
 */
export async function updateSystemSettings(
  input: UpdateSettingsInput,
  actorUserId: string
): Promise<SystemSettingsDto> {
  const parsed = updateSettingsSchema.safeParse(input);
  if (!parsed.success) {
    throw new SettingsValidationError(
      parsed.error.issues[0]?.message ?? 'Data pengaturan tidak valid'
    );
  }
  const data = parsed.data;
  const now = new Date();

  const setValues: Partial<typeof systemSettings.$inferInsert> = {
    updatedAt: now,
  };
  if (data.maxUploadSizeMb !== undefined) {
    setValues.maxUploadSizeMb = data.maxUploadSizeMb;
  }
  if (data.aiDatePrompt !== undefined) {
    setValues.aiDatePrompt = data.aiDatePrompt;
  }
  if (data.autoBackupEnabled !== undefined) {
    setValues.autoBackupEnabled = data.autoBackupEnabled;
  }
  if (data.backupFrequency !== undefined) {
    setValues.backupFrequency = data.backupFrequency;
  }
  if (data.backupTime !== undefined) {
    setValues.backupTime = data.backupTime;
  }

  return db.transaction(async (tx) => {
    const [updated] = await tx
      .insert(systemSettings)
      .values({
        id: DEFAULT_SETTINGS_ID,
        maxUploadSizeMb: data.maxUploadSizeMb ?? DEFAULT_MAX_UPLOAD_SIZE_MB,
        aiDatePrompt: data.aiDatePrompt ?? DEFAULT_AI_DATE_PROMPT,
        aiEnabled: false,
        autoBackupEnabled:
          data.autoBackupEnabled ?? DEFAULT_AUTO_BACKUP_ENABLED,
        backupFrequency: data.backupFrequency ?? DEFAULT_BACKUP_FREQUENCY,
        backupTime: data.backupTime ?? DEFAULT_BACKUP_TIME,
        gdriveRootFolder: DEFAULT_GDRIVE_ROOT_FOLDER,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemSettings.id,
        set: setValues,
      })
      .returning(SAFE_SETTINGS_COLUMNS);

    if (!updated) {
      throw new Error('Gagal menyimpan pengaturan sistem');
    }

    const updatedFields = Object.entries(data)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);

    await recordAuditLog(
      {
        actorUserId,
        action: 'SETTINGS_UPDATED',
        entityType: 'system_setting',
        entityId: DEFAULT_SETTINGS_ID,
        metadata: {
          updatedFields,
          maxUploadSizeMb: updated.maxUploadSizeMb,
          aiDatePromptLength: updated.aiDatePrompt.length,
          autoBackupEnabled: updated.autoBackupEnabled,
          backupFrequency: updated.backupFrequency,
          backupTime: updated.backupTime,
        },
      },
      tx
    );

    return toSystemSettingsDto(updated);
  });
}
