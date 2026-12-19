import {
  and,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import { z } from 'zod';
import { db, type Database } from '@/db';
import { likeInsensitive } from '@/lib/db/like';
import { withImmediateTx } from '@/lib/db/tx';
import {
  dispositionRecipients,
  dispositions,
  fileAssets,
  letterCategories,
  letters,
  users,
  type DispositionStatus,
  type LetterType,
} from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export const DEFAULT_LETTER_PAGE_SIZE = 7;
export const MAX_LETTER_PAGE_SIZE = 100;

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Checks whether a string is a valid calendar date in `YYYY-MM-DD` format.
 */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

const uuidStringSchema = (label: string) =>
  z.string(label).trim().refine(isValidUuid, `${label} tidak valid`);

const isoDateStringSchema = (label: string) =>
  z
    .string(label)
    .trim()
    .refine(isValidIsoDate, `${label} harus berformat YYYY-MM-DD yang valid`);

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

export const createLetterSchema = z.object({
  letterType: z.enum(['MASUK', 'KELUAR'], 'Jenis surat harus MASUK atau KELUAR'),
  letterNumber: z
    .string('Nomor surat wajib diisi')
    .trim()
    .min(1, 'Nomor surat wajib diisi')
    .max(200, 'Nomor surat maksimal 200 karakter'),
  title: z
    .string('Judul / perihal wajib diisi')
    .trim()
    .min(1, 'Judul / perihal wajib diisi')
    .max(300, 'Judul / perihal maksimal 300 karakter'),
  categoryId: uuidStringSchema('Kategori surat'),
  senderOrRecipient: z
    .string('Pengirim / tujuan wajib diisi')
    .trim()
    .min(1, 'Pengirim / tujuan wajib diisi')
    .max(255, 'Pengirim / tujuan maksimal 255 karakter'),
  letterDate: isoDateStringSchema('Tanggal surat'),
  notes: optionalNotesSchema,
  fileAssetId: uuidStringSchema('File surat'),
});

export const updateLetterSchema = z
  .object({
    letterType: z
      .enum(['MASUK', 'KELUAR'], 'Jenis surat harus MASUK atau KELUAR')
      .optional(),
    letterNumber: z
      .string('Nomor surat wajib diisi')
      .trim()
      .min(1, 'Nomor surat wajib diisi')
      .max(200, 'Nomor surat maksimal 200 karakter')
      .optional(),
    title: z
      .string('Judul / perihal wajib diisi')
      .trim()
      .min(1, 'Judul / perihal wajib diisi')
      .max(300, 'Judul / perihal maksimal 300 karakter')
      .optional(),
    categoryId: uuidStringSchema('Kategori surat').optional(),
    senderOrRecipient: z
      .string('Pengirim / tujuan wajib diisi')
      .trim()
      .min(1, 'Pengirim / tujuan wajib diisi')
      .max(255, 'Pengirim / tujuan maksimal 255 karakter')
      .optional(),
    letterDate: isoDateStringSchema('Tanggal surat').optional(),
    notes: optionalNotesSchema,
    fileAssetId: uuidStringSchema('File surat').optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    'Tidak ada data yang diperbarui'
  );

export type CreateLetterInput = z.input<typeof createLetterSchema>;
export type UpdateLetterInput = z.input<typeof updateLetterSchema>;

export type LetterFilterInput = {
  letterType: LetterType;
  q?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
};

export type AggregatedDispositionStatus =
  | 'BELUM_DIDISPOSISI'
  | 'BELUM_DIBACA'
  | 'DIPROSES'
  | 'SELESAI';

export type LetterFileAssetSummary = {
  id: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

export type LetterListItem = {
  id: string;
  letterType: LetterType;
  letterNumber: string;
  title: string;
  categoryId: string;
  categoryName: string;
  senderOrRecipient: string;
  letterDate: string;
  recordedAt: string;
  notes: string | null;
  fileAsset: LetterFileAssetSummary;
  dispositionStatus: AggregatedDispositionStatus;
};

export type LetterDetail = LetterListItem & {
  createdBy: string;
  createdByName: string;
  updatedAt: string;
};

/**
 * Error thrown when request payload or query parameters fail letter validation rules.
 */
export class LetterValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LetterValidationError';
  }
}

/**
 * Error thrown when a target letter is missing or soft-deleted.
 */
export class LetterNotFoundError extends Error {
  constructor(message: string = 'Surat tidak ditemukan') {
    super(message);
    this.name = 'LetterNotFoundError';
  }
}

/**
 * Error thrown when a referenced letter category does not exist.
 */
export class CategoryNotFoundError extends Error {
  constructor(message: string = 'Kategori surat tidak ditemukan') {
    super(message);
    this.name = 'CategoryNotFoundError';
  }
}

/**
 * Error thrown when a referenced file asset does not exist.
 */
export class FileAssetNotFoundError extends Error {
  constructor(message: string = 'File lampiran tidak ditemukan') {
    super(message);
    this.name = 'FileAssetNotFoundError';
  }
}

/**
 * Error thrown when attempting to attach a file asset that is no longer PENDING.
 */
export class FileAssetAlreadyAttachedError extends Error {
  constructor(message: string = 'File sudah terlampir pada arsip lain') {
    super(message);
    this.name = 'FileAssetAlreadyAttachedError';
  }
}

/**
 * Error thrown when an update conflicts with a concurrent modification on the same letter.
 */
export class LetterConflictError extends Error {
  constructor(
    message: string = 'Lampiran surat telah diubah oleh permintaan lain, silakan muat ulang'
  ) {
    super(message);
    this.name = 'LetterConflictError';
  }
}

/**
 * Maps domain letter errors to HTTP status codes and client-safe error messages.
 */
export function getLetterErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof LetterValidationError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof CategoryNotFoundError) {
    return { status: 400, message: error.message };
  }
  if (
    error instanceof LetterNotFoundError ||
    error instanceof FileAssetNotFoundError
  ) {
    return { status: 404, message: error.message };
  }
  if (
    error instanceof FileAssetAlreadyAttachedError ||
    error instanceof LetterConflictError
  ) {
    return { status: 409, message: error.message };
  }
  return null;
}

/**
 * Computes the summary disposition status of a letter from all recipient statuses per FR-015.
 */
export function computeAggregatedDispositionStatus(
  statuses: readonly DispositionStatus[]
): AggregatedDispositionStatus {
  if (statuses.length === 0) {
    return 'BELUM_DIDISPOSISI';
  }
  if (statuses.every((status) => status === 'SELESAI')) {
    return 'SELESAI';
  }
  if (statuses.some((status) => status === 'BELUM_DIBACA')) {
    return 'BELUM_DIBACA';
  }
  return 'DIPROSES';
}

/**
 * Maps an aggregated disposition status code to its Bahasa Indonesia display label.
 */
export function formatDispositionStatusLabel(
  status: AggregatedDispositionStatus
): string {
  switch (status) {
    case 'BELUM_DIDISPOSISI':
      return 'Belum didisposisi';
    case 'BELUM_DIBACA':
      return 'Belum dibaca';
    case 'DIPROSES':
      return 'Diproses';
    case 'SELESAI':
      return 'Selesai';
  }
}

type DbExecutor = Pick<Database, 'select' | 'insert' | 'update'>;

function toIsoString(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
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
    throw new LetterValidationError(
      max !== undefined
        ? `${label} harus bilangan bulat antara 1 dan ${max}`
        : `${label} harus bilangan bulat minimal 1`
    );
  }
  return num;
}

/**
 * Parses and validates URL search parameters for listing or exporting letters.
 */
export function parseLetterFilterParams(
  searchParams: URLSearchParams
): LetterFilterInput {
  const rawType = searchParams.get('letterType')?.trim() || 'MASUK';
  if (rawType !== 'MASUK' && rawType !== 'KELUAR') {
    throw new LetterValidationError('Jenis surat harus MASUK atau KELUAR');
  }

  const rawQuery = searchParams.get('q')?.trim();
  const q = rawQuery && rawQuery.length > 0 ? rawQuery : undefined;

  const rawCategoryId = searchParams.get('categoryId')?.trim();
  const categoryId =
    rawCategoryId && rawCategoryId !== 'ALL' ? rawCategoryId : undefined;
  if (categoryId && !isValidUuid(categoryId)) {
    throw new LetterValidationError('Filter kategori tidak valid');
  }

  const rawDateFrom = searchParams.get('dateFrom')?.trim();
  const dateFrom = rawDateFrom && rawDateFrom.length > 0 ? rawDateFrom : undefined;
  if (dateFrom && !isValidIsoDate(dateFrom)) {
    throw new LetterValidationError('Format tanggal awal tidak valid');
  }

  const rawDateTo = searchParams.get('dateTo')?.trim();
  const dateTo = rawDateTo && rawDateTo.length > 0 ? rawDateTo : undefined;
  if (dateTo && !isValidIsoDate(dateTo)) {
    throw new LetterValidationError('Format tanggal akhir tidak valid');
  }

  const page = parsePositiveInt(
    searchParams.get('page'),
    1,
    'Nomor halaman'
  );
  const pageSize = parsePositiveInt(
    searchParams.get('pageSize'),
    DEFAULT_LETTER_PAGE_SIZE,
    'Ukuran halaman',
    MAX_LETTER_PAGE_SIZE
  );

  return {
    letterType: rawType,
    q,
    categoryId,
    dateFrom,
    dateTo,
    page,
    pageSize,
  };
}

function normalizeLetterFilter(filter: LetterFilterInput): {
  letterType: LetterType;
  q?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
  page: number;
  pageSize: number;
} {
  if (filter.letterType !== 'MASUK' && filter.letterType !== 'KELUAR') {
    throw new LetterValidationError('Jenis surat harus MASUK atau KELUAR');
  }
  if (filter.categoryId && !isValidUuid(filter.categoryId)) {
    throw new LetterValidationError('Filter kategori tidak valid');
  }
  if (filter.dateFrom && !isValidIsoDate(filter.dateFrom)) {
    throw new LetterValidationError('Format tanggal awal tidak valid');
  }
  if (filter.dateTo && !isValidIsoDate(filter.dateTo)) {
    throw new LetterValidationError('Format tanggal akhir tidak valid');
  }

  const page = filter.page ?? 1;
  const pageSize = filter.pageSize ?? DEFAULT_LETTER_PAGE_SIZE;
  if (!Number.isInteger(page) || page < 1) {
    throw new LetterValidationError('Nomor halaman tidak valid');
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_LETTER_PAGE_SIZE) {
    throw new LetterValidationError(
      `Ukuran halaman harus antara 1 dan ${MAX_LETTER_PAGE_SIZE}`
    );
  }

  const q = filter.q?.trim();
  return {
    letterType: filter.letterType,
    q: q && q.length > 0 ? q : undefined,
    categoryId: filter.categoryId,
    dateFrom: filter.dateFrom,
    dateTo: filter.dateTo,
    page,
    pageSize,
  };
}

function buildLetterWhereClause(filter: {
  letterType: LetterType;
  q?: string;
  categoryId?: string;
  dateFrom?: string;
  dateTo?: string;
}) {
  const conditions = [
    isNull(letters.deletedAt),
    eq(letters.letterType, filter.letterType),
  ];

  if (filter.categoryId) {
    conditions.push(eq(letters.categoryId, filter.categoryId));
  }
  if (filter.dateFrom) {
    conditions.push(gte(letters.letterDate, filter.dateFrom));
  }
  if (filter.dateTo) {
    conditions.push(lte(letters.letterDate, filter.dateTo));
  }
  if (filter.q) {
    const pattern = `%${escapeLikePattern(filter.q)}%`;
    const searchPredicate = or(
      likeInsensitive(letters.letterNumber, pattern),
      likeInsensitive(letters.title, pattern)
    );
    if (searchPredicate) {
      conditions.push(searchPredicate);
    }
  }

  return and(...conditions);
}

async function fetchDispositionStatusMap(
  letterIds: string[],
  executor: DbExecutor = db
): Promise<Map<string, DispositionStatus[]>> {
  const statusMap = new Map<string, DispositionStatus[]>();
  if (letterIds.length === 0) {
    return statusMap;
  }

  const rows = await executor
    .select({
      letterId: dispositions.letterId,
      status: dispositionRecipients.status,
    })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .where(inArray(dispositions.letterId, letterIds));

  for (const row of rows) {
    const existing = statusMap.get(row.letterId);
    if (existing) {
      existing.push(row.status);
    } else {
      statusMap.set(row.letterId, [row.status]);
    }
  }

  return statusMap;
}

type JoinedLetterListRow = {
  id: string;
  letterType: LetterType;
  letterNumber: string;
  title: string;
  categoryId: string;
  categoryName: string;
  senderOrRecipient: string;
  letterDate: string;
  recordedAt: Date | string;
  notes: string | null;
  fileAssetId: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

function mapJoinedRowToListItem(
  row: JoinedLetterListRow,
  statusMap: Map<string, DispositionStatus[]>
): LetterListItem {
  return {
    id: row.id,
    letterType: row.letterType,
    letterNumber: row.letterNumber,
    title: row.title,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    senderOrRecipient: row.senderOrRecipient,
    letterDate: row.letterDate,
    recordedAt: toIsoString(row.recordedAt),
    notes: row.notes,
    fileAsset: {
      id: row.fileAssetId,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      originalSizeBytes: row.originalSizeBytes,
      storedSizeBytes: row.storedSizeBytes,
      isCompressed: row.isCompressed,
    },
    dispositionStatus: computeAggregatedDispositionStatus(
      statusMap.get(row.id) ?? []
    ),
  };
}

const letterListSelection = {
  id: letters.id,
  letterType: letters.letterType,
  letterNumber: letters.letterNumber,
  title: letters.title,
  categoryId: letters.categoryId,
  categoryName: letterCategories.name,
  senderOrRecipient: letters.senderOrRecipient,
  letterDate: letters.letterDate,
  recordedAt: letters.recordedAt,
  notes: letters.notes,
  fileAssetId: fileAssets.id,
  originalFilename: fileAssets.originalFilename,
  mimeType: fileAssets.mimeType,
  originalSizeBytes: fileAssets.originalSizeBytes,
  storedSizeBytes: fileAssets.storedSizeBytes,
  isCompressed: fileAssets.isCompressed,
};

/**
 * Lists non-deleted letters with server-side pagination, filters, tab counts, and aggregated disposition status.
 */
export async function listLetters(filter: LetterFilterInput): Promise<{
  items: LetterListItem[];
  total: number;
  counts: { masuk: number; keluar: number };
  page: number;
  pageSize: number;
}> {
  const normalized = normalizeLetterFilter(filter);
  const whereClause = buildLetterWhereClause(normalized);

  const tabCountRows = await db
    .select({
      letterType: letters.letterType,
      count: sql<number>`CAST(count(*) AS INTEGER)`,
    })
    .from(letters)
    .where(isNull(letters.deletedAt))
    .groupBy(letters.letterType);

  let masuk = 0;
  let keluar = 0;
  for (const row of tabCountRows) {
    if (row.letterType === 'MASUK') {
      masuk = Number(row.count ?? 0);
    } else if (row.letterType === 'KELUAR') {
      keluar = Number(row.count ?? 0);
    }
  }

  const [totalRow] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(letters)
    .where(whereClause);

  const total = Number(totalRow?.count ?? 0);
  if (total === 0) {
    return {
      items: [],
      total: 0,
      counts: { masuk, keluar },
      page: 1,
      pageSize: normalized.pageSize,
    };
  }

  const totalPages = Math.max(1, Math.ceil(total / normalized.pageSize));
  const page = Math.min(Math.max(1, normalized.page), totalPages);

  const rows = await db
    .select(letterListSelection)
    .from(letters)
    .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
    .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
    .where(whereClause)
    .orderBy(desc(letters.recordedAt), desc(letters.id))
    .limit(normalized.pageSize)
    .offset((page - 1) * normalized.pageSize);

  const statusMap = await fetchDispositionStatusMap(rows.map((row) => row.id));
  const items = rows.map((row) => mapJoinedRowToListItem(row, statusMap));

  return {
    items,
    total,
    counts: { masuk, keluar },
    page,
    pageSize: normalized.pageSize,
  };
}

/**
 * Lists all non-deleted letters matching the active filters without pagination for Excel export.
 */
export async function listLettersForExport(
  filter: Omit<LetterFilterInput, 'page' | 'pageSize'>
): Promise<LetterListItem[]> {
  const normalized = normalizeLetterFilter({ ...filter, page: 1, pageSize: 1 });
  const whereClause = buildLetterWhereClause(normalized);

  const rows = await db
    .select(letterListSelection)
    .from(letters)
    .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
    .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
    .where(whereClause)
    .orderBy(desc(letters.recordedAt), desc(letters.id));

  if (rows.length === 0) {
    return [];
  }

  const statusMap = await fetchDispositionStatusMap(rows.map((row) => row.id));
  return rows.map((row) => mapJoinedRowToListItem(row, statusMap));
}

async function fetchLetterDetailById(
  id: string,
  executor: DbExecutor = db
): Promise<LetterDetail> {
  const [row] = await executor
    .select({
      ...letterListSelection,
      createdBy: letters.createdBy,
      createdByName: users.fullName,
      updatedAt: letters.updatedAt,
    })
    .from(letters)
    .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
    .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
    .innerJoin(users, eq(letters.createdBy, users.id))
    .where(and(eq(letters.id, id), isNull(letters.deletedAt)))
    .limit(1);

  if (!row) {
    throw new LetterNotFoundError();
  }

  const recipientRows = await executor
    .select({ status: dispositionRecipients.status })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .where(eq(dispositions.letterId, id));

  const dispositionStatus = computeAggregatedDispositionStatus(
    recipientRows.map((item) => item.status)
  );

  return {
    id: row.id,
    letterType: row.letterType,
    letterNumber: row.letterNumber,
    title: row.title,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    senderOrRecipient: row.senderOrRecipient,
    letterDate: row.letterDate,
    recordedAt: toIsoString(row.recordedAt),
    notes: row.notes,
    fileAsset: {
      id: row.fileAssetId,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      originalSizeBytes: row.originalSizeBytes,
      storedSizeBytes: row.storedSizeBytes,
      isCompressed: row.isCompressed,
    },
    dispositionStatus,
    createdBy: row.createdBy,
    createdByName: row.createdByName,
    updatedAt: toIsoString(row.updatedAt),
  };
}

/**
 * Fetches full detail for a non-deleted letter by ID, throwing 404 if absent or soft-deleted.
 */
export async function getLetterDetail(id: string): Promise<LetterDetail> {
  if (!isValidUuid(id)) {
    throw new LetterValidationError('ID surat tidak valid');
  }
  return fetchLetterDetailById(id, db);
}

async function attachPendingFileAsset(
  tx: DbExecutor,
  fileAssetId: string
): Promise<LetterFileAssetSummary> {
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
      throw new FileAssetNotFoundError();
    }
    throw new FileAssetAlreadyAttachedError();
  }

  return attached;
}

/**
 * Atomically attaches a PENDING file asset, records a new letter with server-side `recordedAt`,
 * checks for non-blocking duplicate letter numbers within the same type/year, and logs `LETTER_CREATED`.
 */
export async function createLetter(
  payload: CreateLetterInput,
  actorUserId: string
): Promise<{ letter: LetterDetail; duplicateWarning?: string }> {
  const parsed = createLetterSchema.safeParse(payload);
  if (!parsed.success) {
    throw new LetterValidationError(
      parsed.error.issues[0]?.message ?? 'Data surat tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const attachedAsset = await attachPendingFileAsset(tx, data.fileAssetId);

    const [category] = await tx
      .select({ id: letterCategories.id, name: letterCategories.name })
      .from(letterCategories)
      .where(eq(letterCategories.id, data.categoryId))
      .limit(1);

    if (!category) {
      throw new CategoryNotFoundError();
    }

    const yearStr = data.letterDate.slice(0, 4);
    const normalizedNumber = data.letterNumber.trim().toLowerCase();
    const [duplicateRow] = await tx
      .select({ id: letters.id })
      .from(letters)
      .where(
        and(
          eq(letters.letterType, data.letterType),
          isNull(letters.deletedAt),
          gte(letters.letterDate, `${yearStr}-01-01`),
          lte(letters.letterDate, `${yearStr}-12-31`),
          sql`lower(trim(${letters.letterNumber})) = ${normalizedNumber}`
        )
      )
      .limit(1);

    const duplicateWarning = duplicateRow
      ? `Nomor surat "${data.letterNumber}" sudah pernah dicatat pada ${
          data.letterType === 'MASUK' ? 'Surat Masuk' : 'Surat Keluar'
        } tahun ${yearStr}.`
      : undefined;

    const now = new Date();
    const [created] = await tx
      .insert(letters)
      .values({
        letterType: data.letterType,
        letterNumber: data.letterNumber,
        title: data.title,
        categoryId: data.categoryId,
        senderOrRecipient: data.senderOrRecipient,
        letterDate: data.letterDate,
        recordedAt: now,
        notes: data.notes ?? null,
        fileAssetId: attachedAsset.id,
        createdBy: actorUserId,
        updatedAt: now,
      })
      .returning();

    if (!created) {
      throw new Error('Gagal menyimpan arsip surat');
    }

    const [creator] = await tx
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, actorUserId))
      .limit(1);

    await recordAuditLog(
      {
        actorUserId,
        action: 'LETTER_CREATED',
        entityType: 'letter',
        entityId: created.id,
        metadata: {
          letterType: created.letterType,
          letterNumber: created.letterNumber,
          title: created.title,
          categoryId: created.categoryId,
          fileAssetId: created.fileAssetId,
          duplicateWarning: Boolean(duplicateWarning),
        },
      },
      tx
    );

    const letter: LetterDetail = {
      id: created.id,
      letterType: created.letterType,
      letterNumber: created.letterNumber,
      title: created.title,
      categoryId: created.categoryId,
      categoryName: category.name,
      senderOrRecipient: created.senderOrRecipient,
      letterDate: created.letterDate,
      recordedAt: toIsoString(created.recordedAt),
      notes: created.notes,
      fileAsset: attachedAsset,
      dispositionStatus: 'BELUM_DIDISPOSISI',
      createdBy: created.createdBy,
      createdByName: creator?.fullName ?? '',
      updatedAt: toIsoString(created.updatedAt),
    };

    return duplicateWarning ? { letter, duplicateWarning } : { letter };
  });
}

/**
 * Updates editable letter fields inside a transaction without modifying `recordedAt`,
 * swapping `PENDING` -> `ATTACHED` / old -> `ORPHANED` if a new `fileAssetId` is supplied.
 */
export async function updateLetter(
  id: string,
  payload: UpdateLetterInput,
  actorUserId: string
): Promise<LetterDetail> {
  if (!isValidUuid(id)) {
    throw new LetterValidationError('ID surat tidak valid');
  }

  const parsed = updateLetterSchema.safeParse(payload);
  if (!parsed.success) {
    throw new LetterValidationError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan surat tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const [existing] = await tx
      .select()
      .from(letters)
      .where(and(eq(letters.id, id), isNull(letters.deletedAt)))
      .limit(1);

    if (!existing) {
      throw new LetterNotFoundError();
    }

    if (data.categoryId !== undefined) {
      const [category] = await tx
        .select({ id: letterCategories.id })
        .from(letterCategories)
        .where(eq(letterCategories.id, data.categoryId))
        .limit(1);
      if (!category) {
        throw new CategoryNotFoundError();
      }
    }

    const replacingFile =
      data.fileAssetId !== undefined && data.fileAssetId !== existing.fileAssetId;

    if (replacingFile && data.fileAssetId) {
      await attachPendingFileAsset(tx, data.fileAssetId);
    }

    const updateValues: Partial<typeof letters.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (data.letterType !== undefined) updateValues.letterType = data.letterType;
    if (data.letterNumber !== undefined) updateValues.letterNumber = data.letterNumber;
    if (data.title !== undefined) updateValues.title = data.title;
    if (data.categoryId !== undefined) updateValues.categoryId = data.categoryId;
    if (data.senderOrRecipient !== undefined) {
      updateValues.senderOrRecipient = data.senderOrRecipient;
    }
    if (data.letterDate !== undefined) updateValues.letterDate = data.letterDate;
    if (data.notes !== undefined) updateValues.notes = data.notes;
    if (replacingFile && data.fileAssetId !== undefined) {
      updateValues.fileAssetId = data.fileAssetId;
    }

    const updateWhereConditions = [eq(letters.id, id), isNull(letters.deletedAt)];
    if (replacingFile) {
      updateWhereConditions.push(eq(letters.fileAssetId, existing.fileAssetId));
    }

    const [updated] = await tx
      .update(letters)
      .set(updateValues)
      .where(and(...updateWhereConditions))
      .returning({ id: letters.id });

    if (!updated) {
      if (replacingFile) {
        const [stillExists] = await tx
          .select({ id: letters.id })
          .from(letters)
          .where(and(eq(letters.id, id), isNull(letters.deletedAt)))
          .limit(1);
        if (stillExists) {
          throw new LetterConflictError();
        }
      }
      throw new LetterNotFoundError();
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
        action: 'LETTER_UPDATED',
        entityType: 'letter',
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

    return fetchLetterDetailById(id, tx);
  });
}

/**
 * Atomically soft-deletes a non-deleted letter and appends a `LETTER_DELETED` audit log entry.
 */
export async function softDeleteLetter(
  id: string,
  actorUserId: string
): Promise<void> {
  if (!isValidUuid(id)) {
    throw new LetterValidationError('ID surat tidak valid');
  }

  await withImmediateTx(db, async (tx) => {
    const now = new Date();
    const [deleted] = await tx
      .update(letters)
      .set({
        deletedAt: now,
        updatedAt: now,
      })
      .where(and(eq(letters.id, id), isNull(letters.deletedAt)))
      .returning({
        id: letters.id,
        letterType: letters.letterType,
        letterNumber: letters.letterNumber,
        title: letters.title,
      });

    if (!deleted) {
      throw new LetterNotFoundError();
    }

    await recordAuditLog(
      {
        actorUserId,
        action: 'LETTER_DELETED',
        entityType: 'letter',
        entityId: deleted.id,
        metadata: {
          letterType: deleted.letterType,
          letterNumber: deleted.letterNumber,
          title: deleted.title,
        },
      },
      tx
    );
  });
}
