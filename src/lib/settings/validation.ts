import { z } from 'zod';

export const MIN_UPLOAD_SIZE_MB = 1;
export const MAX_UPLOAD_SIZE_MB = 100;
export const MAX_AI_PROMPT_LENGTH = 1000;

export const BACKUP_FREQUENCY_VALUES = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;
export const BACKUP_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

export const updateSettingsSchema = z
  .object({
    maxUploadSizeMb: z
      .number('Batas ukuran upload harus berupa angka')
      .int('Batas ukuran upload harus berupa bilangan bulat')
      .min(MIN_UPLOAD_SIZE_MB, 'Batas ukuran upload minimal 1 MB')
      .max(MAX_UPLOAD_SIZE_MB, 'Batas ukuran upload maksimal 100 MB')
      .optional(),
    aiDatePrompt: z
      .string('Prompt AI wajib berupa teks')
      .trim()
      .min(1, 'Prompt AI wajib diisi')
      .max(MAX_AI_PROMPT_LENGTH, 'Prompt AI maksimal 1000 karakter')
      .optional(),
    autoBackupEnabled: z
      .boolean('Status jadwal backup otomatis tidak valid')
      .optional(),
    backupFrequency: z
      .enum(BACKUP_FREQUENCY_VALUES, 'Frekuensi backup tidak valid')
      .optional(),
    backupTime: z
      .string('Jam backup wajib berupa teks')
      .trim()
      .regex(
        BACKUP_TIME_REGEX,
        'Format jam backup harus HH:MM (00:00 - 23:59)'
      )
      .optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    'Tidak ada pengaturan yang diperbarui'
  );

export type UpdateSettingsInput = z.input<typeof updateSettingsSchema>;
export type ParsedUpdateSettingsInput = z.output<typeof updateSettingsSchema>;
