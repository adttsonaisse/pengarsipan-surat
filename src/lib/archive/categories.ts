import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import { letterCategories, letters } from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { normalizeLabel } from '@/lib/normalize';

const MAX_LABEL_LENGTH = 80;

const createLabelBodySchema = z.object({
  name: z.string('Nama wajib diisi'),
});

/**
 * Error thrown when attempting to create a label whose normalized name already exists.
 */
export class DuplicateLabelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DuplicateLabelError';
  }
}

/**
 * Error thrown when a category or document type label fails validation rules.
 */
export class LabelValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LabelValidationError';
  }
}

/**
 * Checks whether a database error represents a PostgreSQL unique constraint violation (`23505`).
 */
export function isUniqueViolationError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }

  const record = error as { code?: unknown; cause?: unknown };
  if (record.code === '23505') {
    return true;
  }

  if (record.cause && typeof record.cause === 'object') {
    const cause = record.cause as { code?: unknown };
    if (cause.code === '23505') {
      return true;
    }
  }

  return false;
}

/**
 * Trims and collapses internal whitespace for a new label and computes its normalized key.
 */
export function parseNewLabelInput(raw: string): {
  name: string;
  normalizedName: string;
} {
  if (typeof raw !== 'string') {
    throw new LabelValidationError('Nama harus berupa teks');
  }

  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) {
    throw new LabelValidationError('Nama wajib diisi');
  }

  if (name.length > MAX_LABEL_LENGTH) {
    throw new LabelValidationError(
      `Nama maksimal ${MAX_LABEL_LENGTH} karakter`
    );
  }

  return {
    name,
    normalizedName: normalizeLabel(name),
  };
}

/**
 * Validates a raw JSON request body containing a `{ name }` label field.
 */
export function extractLabelNameFromBody(rawBody: unknown): string {
  const parsed = createLabelBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new LabelValidationError(
      parsed.error.issues[0]?.message ?? 'Nama wajib diisi'
    );
  }
  return parsed.data.name;
}

export type LetterCategoryItem = {
  id: string;
  name: string;
  count: number;
};

/**
 * Lists all letter categories ordered alphabetically with counts of non-deleted letters.
 */
export async function listLetterCategories(): Promise<LetterCategoryItem[]> {
  const rows = await db
    .select({
      id: letterCategories.id,
      name: letterCategories.name,
      count: sql<number>`count(${letters.id})::int`,
    })
    .from(letterCategories)
    .leftJoin(
      letters,
      and(eq(letters.categoryId, letterCategories.id), isNull(letters.deletedAt))
    )
    .groupBy(letterCategories.id, letterCategories.name)
    .orderBy(asc(letterCategories.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    count: Number(row.count ?? 0),
  }));
}

/**
 * Creates a new letter category after validating and checking for normalized duplicates.
 */
export async function createLetterCategory(
  rawName: string,
  actorUserId: string
): Promise<{ id: string; name: string }> {
  const { name, normalizedName } = parseNewLabelInput(rawName);

  const [existing] = await db
    .select({ id: letterCategories.id })
    .from(letterCategories)
    .where(eq(letterCategories.normalizedName, normalizedName))
    .limit(1);

  if (existing) {
    throw new DuplicateLabelError('Kategori sudah ada');
  }

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(letterCategories)
        .values({
          name,
          normalizedName,
        })
        .returning({
          id: letterCategories.id,
          name: letterCategories.name,
        });

      if (!created) {
        throw new Error('Gagal membuat kategori surat');
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'LETTER_CATEGORY_CREATED',
          entityType: 'letter_category',
          entityId: created.id,
          metadata: {
            name: created.name,
            normalizedName,
          },
        },
        tx
      );

      return created;
    });
  } catch (error) {
    if (isUniqueViolationError(error)) {
      throw new DuplicateLabelError('Kategori sudah ada');
    }
    throw error;
  }
}
