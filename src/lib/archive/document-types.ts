import { and, asc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db';
import { withImmediateTx } from '@/lib/db/tx';
import { documentTypes, otherDocuments } from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import {
  DuplicateLabelError,
  isUniqueViolationError,
  parseNewLabelInput,
} from './categories';

export const DOCUMENT_TYPE_BADGE_PALETTE = [
  'indigo',
  'blue',
  'emerald',
  'amber',
  'purple',
  'rose',
  'teal',
] as const;

export type DocumentTypeBadgeColor =
  (typeof DOCUMENT_TYPE_BADGE_PALETTE)[number];

/**
 * Deterministically selects the next badge color from the palette based on existing row count.
 */
export function getNextDocumentTypeBadgeColor(
  existingCount: number
): DocumentTypeBadgeColor {
  const index =
    Math.abs(Math.trunc(existingCount)) % DOCUMENT_TYPE_BADGE_PALETTE.length;
  return DOCUMENT_TYPE_BADGE_PALETTE[index];
}

export type DocumentTypeItem = {
  id: string;
  name: string;
  badgeColor: string;
  count: number;
};

/**
 * Lists all document types ordered alphabetically with counts of non-deleted other documents.
 */
export async function listDocumentTypes(): Promise<DocumentTypeItem[]> {
  const rows = await db
    .select({
      id: documentTypes.id,
      name: documentTypes.name,
      badgeColor: documentTypes.badgeColor,
      count: sql<number>`CAST(count(${otherDocuments.id}) AS INTEGER)`,
    })
    .from(documentTypes)
    .leftJoin(
      otherDocuments,
      and(
        eq(otherDocuments.documentTypeId, documentTypes.id),
        isNull(otherDocuments.deletedAt)
      )
    )
    .groupBy(
      documentTypes.id,
      documentTypes.name,
      documentTypes.badgeColor
    )
    .orderBy(asc(documentTypes.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    badgeColor: row.badgeColor,
    count: Number(row.count ?? 0),
  }));
}

/**
 * Creates a new document type with deterministic badge color cycling and duplicate guard.
 */
export async function createDocumentType(
  rawName: string,
  actorUserId: string
): Promise<{ id: string; name: string; badgeColor: string }> {
  const { name, normalizedName } = parseNewLabelInput(rawName);

  const [existing] = await db
    .select({ id: documentTypes.id })
    .from(documentTypes)
    .where(eq(documentTypes.normalizedName, normalizedName))
    .limit(1);

  if (existing) {
    throw new DuplicateLabelError('Jenis dokumen sudah ada');
  }

  const [countRow] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(documentTypes);
  const badgeColor = getNextDocumentTypeBadgeColor(Number(countRow?.count ?? 0));

  try {
    return await withImmediateTx(db, async (tx) => {
      const [created] = await tx
        .insert(documentTypes)
        .values({
          name,
          normalizedName,
          badgeColor,
        })
        .returning({
          id: documentTypes.id,
          name: documentTypes.name,
          badgeColor: documentTypes.badgeColor,
        });

      if (!created) {
        throw new Error('Gagal membuat jenis dokumen');
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'DOCUMENT_TYPE_CREATED',
          entityType: 'document_type',
          entityId: created.id,
          metadata: {
            name: created.name,
            normalizedName,
            badgeColor: created.badgeColor,
          },
        },
        tx
      );

      return created;
    });
  } catch (error) {
    if (isUniqueViolationError(error)) {
      throw new DuplicateLabelError('Jenis dokumen sudah ada');
    }
    throw error;
  }
}
