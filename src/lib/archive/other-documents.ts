import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db, type Database } from '@/db';
import { likeInsensitive } from '@/lib/db/like';
import { withImmediateTx } from '@/lib/db/tx';
import {
  documentTypes,
  fileAssets,
  otherDocuments,
  users,
} from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export const DEFAULT_OTHER_DOC_PAGE_SIZE = 7;
export const MAX_OTHER_DOC_PAGE_SIZE = 100;

const uuidStringSchema = (label: string) =>
  z.string(label).trim().refine(isValidUuid, `${label} tidak valid`);

const optionalNotesSchema = z
  .string('Keterangan harus berupa teks')
  .trim()
  .max(2000, 'Keterangan maksimal 2000 karakter')
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    return value && value.length > 0 ? value : null;
  });

export const createOtherDocumentSchema = z.object({
  title: z
    .string('Judul dokumen wajib diisi')
    .trim()
    .min(1, 'Judul dokumen wajib diisi')
    .max(300, 'Judul dokumen maksimal 300 karakter'),
  documentTypeId: uuidStringSchema('Jenis dokumen'),
  notes: optionalNotesSchema,
  fileAssetId: uuidStringSchema('File dokumen'),
});

export const updateOtherDocumentSchema = z
  .object({
    title: z
      .string('Judul dokumen wajib diisi')
      .trim()
      .min(1, 'Judul dokumen wajib diisi')
      .max(300, 'Judul dokumen maksimal 300 karakter')
      .optional(),
    documentTypeId: uuidStringSchema('Jenis dokumen').optional(),
    notes: optionalNotesSchema,
    fileAssetId: uuidStringSchema('File dokumen').optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    'Tidak ada data yang diperbarui'
  );

export type CreateOtherDocumentInput = z.input<typeof createOtherDocumentSchema>;
export type UpdateOtherDocumentInput = z.input<typeof updateOtherDocumentSchema>;

export type OtherDocumentFilterInput = {
  q?: string;
  documentTypeId?: string;
  page?: number;
  pageSize?: number;
};

export type OtherDocumentFileAssetSummary = {
  id: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

export type OtherDocumentTypeSummary = {
  id: string;
  name: string;
  badgeColor: string;
};

export type OtherDocumentListItem = {
  id: string;
  title: string;
  documentTypeId: string;
  documentType: OtherDocumentTypeSummary;
  notes: string | null;
  recordedAt: string;
  fileAsset: OtherDocumentFileAssetSummary;
};

export type OtherDocumentDetail = OtherDocumentListItem & {
  createdBy: string;
  createdByName: string;
  updatedAt: string;
};

/**
 * Error thrown when request payload or query parameters fail validation.
 */
export class OtherDocumentValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OtherDocumentValidationError';
  }
}

/**
 * Error thrown when a referenced document type does not exist.
 */
export class DocumentTypeNotFoundError extends Error {
  constructor(message: string = 'Jenis dokumen tidak ditemukan') {
    super(message);
    this.name = 'DocumentTypeNotFoundError';
  }
}

/**
 * Error thrown when a target other document is missing or soft-deleted.
 */
export class OtherDocumentNotFoundError extends Error {
  constructor(message: string = 'Dokumen tidak ditemukan') {
    super(message);
    this.name = 'OtherDocumentNotFoundError';
  }
}

/**
 * Error thrown when a referenced file asset does not exist.
 */
export class OtherDocumentFileNotFoundError extends Error {
  constructor(message: string = 'File dokumen tidak ditemukan') {
    super(message);
    this.name = 'OtherDocumentFileNotFoundError';
  }
}

/**
 * Error thrown when attempting to attach a file asset that is no longer PENDING.
 */
export class OtherDocumentFileAlreadyAttachedError extends Error {
  constructor(message: string = 'File sudah terlampir pada arsip lain') {
    super(message);
    this.name = 'OtherDocumentFileAlreadyAttachedError';
  }
}

/**
 * Error thrown when an update conflicts with a concurrent modification on the same document.
 */
export class OtherDocumentConflictError extends Error {
  constructor(
    message: string = 'Lampiran dokumen telah diubah oleh permintaan lain, silakan muat ulang'
  ) {
    super(message);
    this.name = 'OtherDocumentConflictError';
  }
}

/**
 * Maps domain errors for other documents to HTTP status codes and client-safe messages.
 */
export function getOtherDocumentErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (
    error instanceof OtherDocumentValidationError ||
    error instanceof DocumentTypeNotFoundError
  ) {
    return { status: 400, message: error.message };
  }
  if (
    error instanceof OtherDocumentNotFoundError ||
    error instanceof OtherDocumentFileNotFoundError
  ) {
    return { status: 404, message: error.message };
  }
  if (
    error instanceof OtherDocumentFileAlreadyAttachedError ||
    error instanceof OtherDocumentConflictError
  ) {
    return { status: 409, message: error.message };
  }
  return null;
}

type DbExecutor = Pick<Database, 'select' | 'insert' | 'update'>;

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function parsePositiveInt(
  raw: string | null,
  fallback: number,
  label: string,
  max?: number
): number {
  if (raw === null || raw.trim() === '') {
    return fallback;
  }
  const num = Number(raw);
  if (!Number.isInteger(num) || num < 1 || (max !== undefined && num > max)) {
    throw new OtherDocumentValidationError(
      max !== undefined
        ? `${label} harus bilangan bulat antara 1 dan ${max}`
        : `${label} harus bilangan bulat minimal 1`
    );
  }
  return num;
}

/**
 * Parses and validates URL search parameters for listing other documents.
 */
export function parseOtherDocumentFilterParams(
  searchParams: URLSearchParams
): OtherDocumentFilterInput {
  const rawQuery = searchParams.get('q')?.trim();
  const q = rawQuery && rawQuery.length > 0 ? rawQuery : undefined;

  const rawTypeId = searchParams.get('documentTypeId')?.trim();
  const documentTypeId =
    rawTypeId && rawTypeId !== 'ALL' ? rawTypeId : undefined;
  if (documentTypeId && !isValidUuid(documentTypeId)) {
    throw new OtherDocumentValidationError('Filter jenis dokumen tidak valid');
  }

  const page = parsePositiveInt(
    searchParams.get('page'),
    1,
    'Nomor halaman'
  );
  const pageSize = parsePositiveInt(
    searchParams.get('pageSize'),
    DEFAULT_OTHER_DOC_PAGE_SIZE,
    'Ukuran halaman',
    MAX_OTHER_DOC_PAGE_SIZE
  );

  return {
    q,
    documentTypeId,
    page,
    pageSize,
  };
}

function normalizeOtherDocumentFilter(filter: OtherDocumentFilterInput): {
  q?: string;
  documentTypeId?: string;
  page: number;
  pageSize: number;
} {
  if (filter.documentTypeId && !isValidUuid(filter.documentTypeId)) {
    throw new OtherDocumentValidationError('Filter jenis dokumen tidak valid');
  }

  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? DEFAULT_OTHER_DOC_PAGE_SIZE;
  if (!Number.isInteger(page) || page < 1) {
    throw new OtherDocumentValidationError('Nomor halaman tidak valid');
  }
  if (
    !Number.isInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > MAX_OTHER_DOC_PAGE_SIZE
  ) {
    throw new OtherDocumentValidationError(
      `Ukuran halaman harus antara 1 dan ${MAX_OTHER_DOC_PAGE_SIZE}`
    );
  }

  const q = filter.q?.trim();
  return {
    q: q && q.length > 0 ? q : undefined,
    documentTypeId: filter.documentTypeId,
    page,
    pageSize,
  };
}

function buildOtherDocumentWhereClause(filter: {
  q?: string;
  documentTypeId?: string;
}) {
  const conditions = [isNull(otherDocuments.deletedAt)];

  if (filter.documentTypeId) {
    conditions.push(eq(otherDocuments.documentTypeId, filter.documentTypeId));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q)}%`;
    const searchPredicate = or(
      likeInsensitive(otherDocuments.title, pattern),
      likeInsensitive(otherDocuments.notes, pattern)
    );
    if (searchPredicate) {
      conditions.push(searchPredicate);
    }
  }

  return and(...conditions);
}

const otherDocumentListSelection = {
  id: otherDocuments.id,
  title: otherDocuments.title,
  documentTypeId: otherDocuments.documentTypeId,
  documentTypeName: documentTypes.name,
  documentTypeBadgeColor: documentTypes.badgeColor,
  notes: otherDocuments.notes,
  recordedAt: otherDocuments.recordedAt,
  fileAssetId: fileAssets.id,
  originalFilename: fileAssets.originalFilename,
  mimeType: fileAssets.mimeType,
  originalSizeBytes: fileAssets.originalSizeBytes,
  storedSizeBytes: fileAssets.storedSizeBytes,
  isCompressed: fileAssets.isCompressed,
};

type JoinedOtherDocumentRow = {
  id: string;
  title: string;
  documentTypeId: string;
  documentTypeName: string;
  documentTypeBadgeColor: string;
  notes: string | null;
  recordedAt: Date | string;
  fileAssetId: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

function mapJoinedRowToListItem(
  row: JoinedOtherDocumentRow
): OtherDocumentListItem {
  return {
    id: row.id,
    title: row.title,
    documentTypeId: row.documentTypeId,
    documentType: {
      id: row.documentTypeId,
      name: row.documentTypeName,
      badgeColor: row.documentTypeBadgeColor,
    },
    notes: row.notes,
    recordedAt: toIsoString(row.recordedAt),
    fileAsset: {
      id: row.fileAssetId,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      originalSizeBytes: row.originalSizeBytes,
      storedSizeBytes: row.storedSizeBytes,
      isCompressed: row.isCompressed,
    },
  };
}

/**
 * Lists non-deleted other documents with server-side pagination, type/search filters, and totalAll count.
 */
export async function listOtherDocuments(
  filter: OtherDocumentFilterInput = {}
): Promise<{
  items: OtherDocumentListItem[];
  total: number;
  totalAll: number;
  page: number;
  pageSize: number;
}> {
  const normalized = normalizeOtherDocumentFilter(filter);
  const whereClause = buildOtherDocumentWhereClause(normalized);

  const [allCountRow] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(otherDocuments)
    .where(isNull(otherDocuments.deletedAt));

  const totalAll = Number(allCountRow?.count ?? 0);

  const [totalRow] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(otherDocuments)
    .where(whereClause);

  const total = Number(totalRow?.count ?? 0);
  if (total === 0) {
    return {
      items: [],
      total: 0,
      totalAll,
      page: 1,
      pageSize: normalized.pageSize,
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / normalized.pageSize));
  const page = Math.min(Math.max(1, normalized.page), totalPages);

  const rows = await db
    .select(otherDocumentListSelection)
    .from(otherDocuments)
    .innerJoin(documentTypes, eq(otherDocuments.documentTypeId, documentTypes.id))
    .innerJoin(fileAssets, eq(otherDocuments.fileAssetId, fileAssets.id))
    .where(whereClause)
    .orderBy(desc(otherDocuments.recordedAt), desc(otherDocuments.id))
    .limit(normalized.pageSize)
    .offset((page - 1) * normalized.pageSize);

  return {
    items: rows.map(mapJoinedRowToListItem),
    total,
    totalAll,
    page,
    pageSize: normalized.pageSize,
  };
}

async function fetchOtherDocumentDetailById(
  id: string,
  executor: DbExecutor = db
): Promise<OtherDocumentDetail> {
  const [row] = await executor
    .select({
      ...otherDocumentListSelection,
      createdBy: otherDocuments.createdBy,
      createdByName: users.fullName,
      updatedAt: otherDocuments.updatedAt,
    })
    .from(otherDocuments)
    .innerJoin(documentTypes, eq(otherDocuments.documentTypeId, documentTypes.id))
    .innerJoin(fileAssets, eq(otherDocuments.fileAssetId, fileAssets.id))
    .innerJoin(users, eq(otherDocuments.createdBy, users.id))
    .where(and(eq(otherDocuments.id, id), isNull(otherDocuments.deletedAt)))
    .limit(1);

  if (!row) {
    throw new OtherDocumentNotFoundError();
  }

  return {
    ...mapJoinedRowToListItem(row),
    createdBy: row.createdBy,
    createdByName: row.createdByName,
    updatedAt: toIsoString(row.updatedAt),
  };
}

/**
 * Fetches full detail for a non-deleted other document by ID, throwing 404 if absent or soft-deleted.
 */
export async function getOtherDocumentDetail(
  id: string
): Promise<OtherDocumentDetail> {
  if (!isValidUuid(id)) {
    throw new OtherDocumentValidationError('ID dokumen tidak valid');
  }
  return fetchOtherDocumentDetailById(id, db);
}

async function attachPendingFileAsset(
  tx: DbExecutor,
  fileAssetId: string
): Promise<OtherDocumentFileAssetSummary> {
  const [attached] = await tx
    .update(fileAssets)
    .set({ status: 'ATTACHED' })
    .where(and(eq(fileAssets.id, fileAssetId), eq(fileAssets.status, 'PENDING')))
    .returning({
      id: fileAssets.id,
      originalFilename: fileAssets.originalFilename,
      mimeType: fileAssets.mimeType,
      originalSizeBytes: fileAssets.originalSizeBytes,
      storedSizeBytes: fileAssets.storedSizeBytes,
      isCompressed: fileAssets.isCompressed,
    });

  if (!attached) {
    const [existing] = await tx
      .select({ id: fileAssets.id })
      .from(fileAssets)
      .where(eq(fileAssets.id, fileAssetId))
      .limit(1);

    if (!existing) {
      throw new OtherDocumentFileNotFoundError();
    }
    throw new OtherDocumentFileAlreadyAttachedError();
  }

  return attached;
}

/**
 * Atomically attaches a PENDING file asset, creates an other-document record with server `recordedAt`,
 * and logs `OTHER_DOCUMENT_CREATED` inside a single transaction.
 */
export async function createOtherDocument(
  payload: CreateOtherDocumentInput,
  actorUserId: string
): Promise<{ document: OtherDocumentDetail }> {
  const parsed = createOtherDocumentSchema.safeParse(payload);
  if (!parsed.success) {
    throw new OtherDocumentValidationError(
      parsed.error.issues[0]?.message ?? 'Data dokumen tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const attachedAsset = await attachPendingFileAsset(tx, data.fileAssetId);

    const [docType] = await tx
      .select({
        id: documentTypes.id,
        name: documentTypes.name,
        badgeColor: documentTypes.badgeColor,
      })
      .from(documentTypes)
      .where(eq(documentTypes.id, data.documentTypeId))
      .limit(1);

    if (!docType) {
      throw new DocumentTypeNotFoundError();
    }

    const now = new Date();
    const [created] = await tx
      .insert(otherDocuments)
      .values({
        title: data.title,
        documentTypeId: data.documentTypeId,
        notes: data.notes ?? null,
        recordedAt: now,
        fileAssetId: attachedAsset.id,
        createdBy: actorUserId,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new Error('Gagal menyimpan dokumen lain');
    }

    const [creator] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);

    await recordAuditLog(
      {
        actorUserId,
        action: 'OTHER_DOCUMENT_CREATED',
        entityType: 'other_document',
        entityId: created.id,
        metadata: {
          title: created.title,
          documentTypeId: created.documentTypeId,
          fileAssetId: created.fileAssetId,
        },
      },
      tx
    );

    const document: OtherDocumentDetail = {
      id: created.id,
      title: created.title,
      documentTypeId: created.documentTypeId,
      documentType: docType,
      notes: created.notes,
      recordedAt: toIsoString(created.recordedAt),
      fileAsset: attachedAsset,
      createdBy: created.createdBy,
      createdByName: creator?.fullName ?? '',
      updatedAt: toIsoString(created.updatedAt),
    };

    return { document };
  });
}

/**
 * Updates editable other-document fields inside a transaction without mutating `recordedAt`,
 * guarding concurrent file swaps via row lock + optimistic `fileAssetId` check.
 */
export async function updateOtherDocument(
  id: string,
  payload: UpdateOtherDocumentInput,
  actorUserId: string
): Promise<OtherDocumentDetail> {
  if (!isValidUuid(id)) {
    throw new OtherDocumentValidationError('ID dokumen tidak valid');
  }

  const parsed = updateOtherDocumentSchema.safeParse(payload);
  if (!parsed.success) {
    throw new OtherDocumentValidationError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan dokumen tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const [existing] = await tx
      .select()
      .from(otherDocuments)
      .where(and(eq(otherDocuments.id, id), isNull(otherDocuments.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new OtherDocumentNotFoundError();
    }

    if (data.documentTypeId !== undefined) {
      const [docType] = await tx
        .select({ id: documentTypes.id })
        .from(documentTypes)
        .where(eq(documentTypes.id, data.documentTypeId))
        .limit(1);

      if (!docType) {
        throw new DocumentTypeNotFoundError();
      }
    }

    const replacingFile =
      data.fileAssetId !== undefined &&
      data.fileAssetId !== existing.fileAssetId;

    if (replacingFile && data.fileAssetId) {
      await attachPendingFileAsset(tx, data.fileAssetId);
    }

    const updateValues: Partial<typeof otherDocuments.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.title !== undefined) updateValues.title = data.title;
    if (data.documentTypeId !== undefined) {
      updateValues.documentTypeId = data.documentTypeId;
    }
    if (data.notes !== undefined) updateValues.notes = data.notes;
    if (replacingFile && data.fileAssetId !== undefined) {
      updateValues.fileAssetId = data.fileAssetId;
    }

    const updateWhereConditions = [
      eq(otherDocuments.id, id),
      isNull(otherDocuments.deletedAt),
    ];
    if (replacingFile) {
      updateWhereConditions.push(
        eq(otherDocuments.fileAssetId, existing.fileAssetId)
      );
    }

    const [updated] = await tx
      .update(otherDocuments)
      .set(updateValues)
      .where(and(...updateWhereConditions))
      .returning({ id: otherDocuments.id });

    if (!updated) {
      if (replacingFile) {
        const [stillExists] = await tx
          .select({ id: otherDocuments.id })
          .from(otherDocuments)
          .where(
            and(eq(otherDocuments.id, id), isNull(otherDocuments.deletedAt))
          )
          .limit(1);
        if (stillExists) {
          throw new OtherDocumentConflictError();
        }
      }
      throw new OtherDocumentNotFoundError();
    }

    if (replacingFile) {
      await tx
        .update(fileAssets)
        .set({ status: 'ORPHANED' })
        .where(eq(fileAssets.id, existing.fileAssetId));
    }

    await recordAuditLog(
      {
        actorUserId,
        action: 'OTHER_DOCUMENT_UPDATED',
        entityType: 'other_document',
        entityId: updated.id,
        metadata: {
          updatedFields: Object.keys(updateValues).filter(
            (key) => key !== 'updatedAt'
          ),
          ...(replacingFile
            ? {
                previousFileAssetId: existing.fileAssetId,
                newFileAssetId: data.fileAssetId,
              }
            : {}),
        },
      },
      tx
    );

    return fetchOtherDocumentDetailById(id, tx);
  });
}

/**
 * Atomically soft-deletes a non-deleted other document and appends an `OTHER_DOCUMENT_DELETED` audit log.
 */
export async function softDeleteOtherDocument(
  id: string,
  actorUserId: string
): Promise<void> {
  if (!isValidUuid(id)) {
    throw new OtherDocumentValidationError('ID dokumen tidak valid');
  }

  await withImmediateTx(db, async (tx) => {
    const now = new Date();
    const [deleted] = await tx
      .update(otherDocuments)
      .set({
        deletedAt: now,
        updatedAt: now,
      })
      .where(and(eq(otherDocuments.id, id), isNull(otherDocuments.deletedAt)))
      .returning({
        id: otherDocuments.id,
        title: otherDocuments.title,
        documentTypeId: otherDocuments.documentTypeId,
      });

    if (!deleted) {
      throw new OtherDocumentNotFoundError();
    }

    await recordAuditLog(
      {
        actorUserId,
        action: 'OTHER_DOCUMENT_DELETED',
        entityType: 'other_document',
        entityId: deleted.id,
        metadata: {
          title: deleted.title,
          documentTypeId: deleted.documentTypeId,
        },
      },
      tx
    );
  });
}
