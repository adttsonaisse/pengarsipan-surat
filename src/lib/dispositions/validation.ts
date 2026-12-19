import { z } from 'zod';
import type { DispositionStatus } from '@/db/schema';
import { isValidIsoDate } from '@/lib/archive/letters';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export const DISPOSITION_STATUS_VALUES = [
  'BELUM_DIBACA',
  'DIPROSES',
  'SELESAI',
] as const;

const VALID_DISPOSITION_STATUS_SET = new Set<DispositionStatus>(
  DISPOSITION_STATUS_VALUES
);

/**
 * Returns the current calendar date (`YYYY-MM-DD`) in `Asia/Jakarta`.
 */
export function getJakartaTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).formatToParts(now);

  const year = parts.find((part) => part.type === 'year')?.value ?? '1970';
  const month = parts.find((part) => part.type === 'month')?.value ?? '01';
  const day = parts.find((part) => part.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

function buildCreateDispositionSchema(resolveTodayIso: () => string) {
  return z
    .object({
      letterId: z
        .string('ID surat wajib diisi')
        .trim()
        .refine(isValidUuid, 'ID surat tidak valid')
        .transform((value) => value.toLowerCase()),
      recipientDepartmentIds: z
        .array(
          z.string('ID bagian penerima tidak valid').trim(),
          'Penerima / bagian wajib dipilih'
        )
        .min(1, 'Pilih minimal 1 penerima / bagian')
        .superRefine((items, ctx) => {
          if (items.length === 1 && items[0] === 'ALL') {
            return;
          }
          for (const item of items) {
            if (!isValidUuid(item)) {
              ctx.addIssue({
                code: 'custom',
                message:
                  item === 'ALL'
                    ? 'Pilihan Semua Bagian tidak dapat digabung dengan bagian spesifik'
                    : 'ID bagian penerima tidak valid',
              });
              return;
            }
          }
        })
        .transform((items): ['ALL'] | string[] => {
          if (items.length === 1 && items[0] === 'ALL') {
            return ['ALL'];
          }
          return Array.from(new Set(items.map((item) => item.toLowerCase())));
        }),
      instruction: z
        .string('Instruksi disposisi wajib diisi')
        .trim()
        .min(1, 'Instruksi disposisi wajib diisi')
        .max(200, 'Instruksi disposisi maksimal 200 karakter'),
      dueDate: z
        .string('Batas waktu tidak valid')
        .trim()
        .nullable()
        .optional()
        .transform((value) => {
          if (value === undefined || value === null || value === '') {
            return null;
          }
          return value;
        })
        .refine(
          (value) => value === null || isValidIsoDate(value),
          'Batas waktu harus berformat YYYY-MM-DD yang valid'
        ),
    })
    .superRefine((data, ctx) => {
      if (data.dueDate !== null) {
        const todayIso = resolveTodayIso();
        if (data.dueDate < todayIso) {
          ctx.addIssue({
            code: 'custom',
            path: ['dueDate'],
            message: 'Batas waktu tidak boleh lebih awal dari hari ini',
          });
        }
      }
    });
}

export const createDispositionSchema = buildCreateDispositionSchema(() =>
  getJakartaTodayIso()
);

export type CreateDispositionInput = z.input<typeof createDispositionSchema>;
export type ParsedDispositionInput = z.output<typeof createDispositionSchema>;

export type ValidateDispositionResult =
  | { ok: true; data: ParsedDispositionInput }
  | { ok: false; error: string };

/**
 * Validates a disposition creation payload against an explicit or current `Asia/Jakarta` date.
 */
export function validateDispositionInput(
  input: CreateDispositionInput & { todayIso?: string }
): ValidateDispositionResult {
  const { todayIso, ...payload } = input;
  if (todayIso !== undefined && !isValidIsoDate(todayIso)) {
    return { ok: false, error: 'Tanggal referensi tidak valid' };
  }

  const schema =
    todayIso !== undefined
      ? buildCreateDispositionSchema(() => todayIso)
      : createDispositionSchema;

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? 'Data disposisi tidak valid',
    };
  }

  return { ok: true, data: parsed.data };
}

export const updateDispositionStatusSchema = z.object({
  status: z.enum(DISPOSITION_STATUS_VALUES, 'Status disposisi tidak valid'),
  followUpNote: z
    .string('Catatan tindak lanjut harus berupa teks')
    .trim()
    .max(1000, 'Catatan tindak lanjut maksimal 1000 karakter')
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined) {
        return undefined;
      }
      return value && value.length > 0 ? value : null;
    }),
  expectedVersion: z
    .number('Versi disposisi wajib diisi')
    .int('Versi disposisi harus berupa bilangan bulat')
    .min(1, 'Versi disposisi minimal 1'),
});

export type UpdateDispositionStatusInput = z.input<
  typeof updateDispositionStatusSchema
>;

/**
 * Checks whether a disposition recipient status transition uses valid workflow states.
 */
export function isValidStatusTransition(
  from: DispositionStatus,
  to: DispositionStatus
): boolean {
  return (
    VALID_DISPOSITION_STATUS_SET.has(from) &&
    VALID_DISPOSITION_STATUS_SET.has(to)
  );
}
