import { sql, type SQL } from 'drizzle-orm';
import { db } from '@/db';
import { isValidUuid } from '@/lib/upload/file-route-helpers';
import { isValidIsoDate } from './letters';

export const DEFAULT_SEARCH_PAGE_SIZE = 10;
export const MAX_SEARCH_PAGE_SIZE = 50;
export const MAX_SEARCH_PAGE = 1_000_000;

export type UnifiedSearchKind = 'ALL' | 'MASUK' | 'KELUAR' | 'DOKUMEN';
export type UnifiedSearchSort = 'newest' | 'oldest' | 'title_asc';

export type UnifiedSearchParams = {
  q?: string;
  kind?: UnifiedSearchKind;
  categoryOrTypeId?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: UnifiedSearchSort;
  page?: number;
  pageSize?: number;
};

export type NormalizedSearchParams = {
  q?: string;
  kind: UnifiedSearchKind;
  categoryOrTypeId?: string;
  dateFrom?: string;
  dateTo?: string;
  sort: UnifiedSearchSort;
  page: number;
  pageSize: number;
};

export type UnifiedSearchFileAssetSummary = {
  id: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

export type UnifiedSearchRow = {
  id: string;
  kind: 'MASUK' | 'KELUAR' | 'DOKUMEN';
  title: string;
  letterNumber: string | null;
  categoryOrTypeId: string;
  categoryOrTypeName: string;
  badgeColor: string | null;
  senderOrRecipient: string | null;
  letterDate: string | null;
  effectiveDate: string;
  recordedAt: string;
  notes: string | null;
  fileAsset: UnifiedSearchFileAssetSummary;
};

/**
 * Error thrown when unified search query parameters fail validation.
 */
export class SearchValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SearchValidationError';
  }
}

/**
 * Maps domain search errors to HTTP status codes and safe messages.
 */
export function getSearchErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof SearchValidationError) {
    return { status: 400, message: error.message };
  }
  return null;
}

const VALID_KINDS = new Set<UnifiedSearchKind>([
  'ALL',
  'MASUK',
  'KELUAR',
  'DOKUMEN',
]);
const VALID_SORTS = new Set<UnifiedSearchSort>([
  'newest',
  'oldest',
  'title_asc',
]);

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function clampPage(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return 1;
  }
  const truncated = Math.trunc(num);
  return Math.min(MAX_SEARCH_PAGE, Math.max(1, truncated));
}

function clampPageSize(value: unknown): number {
  if (value === undefined || value === null || value === '') {
    return DEFAULT_SEARCH_PAGE_SIZE;
  }
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) {
    return DEFAULT_SEARCH_PAGE_SIZE;
  }
  const truncated = Math.trunc(num);
  return Math.min(MAX_SEARCH_PAGE_SIZE, Math.max(1, truncated));
}

/**
 * Normalizes raw search input with safe defaults (`ALL`, `newest`, `page: 1`, `pageSize: 10` clamped `1..50`)
 * and validates optional UUID and `YYYY-MM-DD` date filters.
 */
export function normalizeSearchParams(
  raw: Record<string, unknown> | UnifiedSearchParams = {}
): NormalizedSearchParams {
  const q = readOptionalTrimmedString(raw.q);

  const rawKind = readOptionalTrimmedString(raw.kind);
  const kind: UnifiedSearchKind =
    rawKind && VALID_KINDS.has(rawKind as UnifiedSearchKind)
      ? (rawKind as UnifiedSearchKind)
      : 'ALL';

  const rawSort = readOptionalTrimmedString(raw.sort);
  const sort: UnifiedSearchSort =
    rawSort && VALID_SORTS.has(rawSort as UnifiedSearchSort)
      ? (rawSort as UnifiedSearchSort)
      : 'newest';

  const rawCategoryOrTypeId = readOptionalTrimmedString(raw.categoryOrTypeId);
  const categoryOrTypeId =
    rawCategoryOrTypeId && rawCategoryOrTypeId !== 'ALL'
      ? rawCategoryOrTypeId
      : undefined;
  if (categoryOrTypeId && !isValidUuid(categoryOrTypeId)) {
    throw new SearchValidationError(
      'Filter kategori / jenis dokumen tidak valid'
    );
  }

  const dateFrom = readOptionalTrimmedString(raw.dateFrom);
  if (dateFrom && !isValidIsoDate(dateFrom)) {
    throw new SearchValidationError('Format tanggal awal tidak valid');
  }

  const dateTo = readOptionalTrimmedString(raw.dateTo);
  if (dateTo && !isValidIsoDate(dateTo)) {
    throw new SearchValidationError('Format tanggal akhir tidak valid');
  }

  const page = clampPage(raw.page);
  const pageSize = clampPageSize(raw.pageSize);

  return {
    q,
    kind,
    categoryOrTypeId,
    dateFrom,
    dateTo,
    sort,
    page,
    pageSize,
  };
}

/**
 * Strictly parses URL search parameters for `/api/search` and SSR pages,
 * throwing `SearchValidationError` on unrecognized filter/sort/numeric tokens.
 */
export function parseSearchQueryParams(
  searchParams: URLSearchParams
): NormalizedSearchParams {
  const rawKind = searchParams.get('kind')?.trim();
  if (rawKind && !VALID_KINDS.has(rawKind as UnifiedSearchKind)) {
    throw new SearchValidationError('Filter jenis arsip tidak valid');
  }

  const rawSort = searchParams.get('sort')?.trim();
  if (rawSort && !VALID_SORTS.has(rawSort as UnifiedSearchSort)) {
    throw new SearchValidationError('Urutan hasil pencarian tidak valid');
  }

  const rawPage = searchParams.get('page')?.trim();
  let page: number | undefined;
  if (rawPage) {
    const parsedPage = Number(rawPage);
    if (!Number.isInteger(parsedPage) || parsedPage < 1) {
      throw new SearchValidationError(
        'Nomor halaman harus bilangan bulat minimal 1'
      );
    }
    page = parsedPage;
  }

  const rawPageSize = searchParams.get('pageSize')?.trim();
  let pageSize: number | undefined;
  if (rawPageSize) {
    const parsedPageSize = Number(rawPageSize);
    if (!Number.isInteger(parsedPageSize)) {
      throw new SearchValidationError('Ukuran halaman harus berupa angka bulat');
    }
    pageSize = parsedPageSize;
  }

  return normalizeSearchParams({
    q: searchParams.get('q') ?? undefined,
    kind: rawKind || undefined,
    categoryOrTypeId: searchParams.get('categoryOrTypeId') ?? undefined,
    dateFrom: searchParams.get('dateFrom') ?? undefined,
    dateTo: searchParams.get('dateTo') ?? undefined,
    sort: rawSort || undefined,
    page,
    pageSize,
  });
}

function getInnerOrderClause(sort: UnifiedSearchSort): SQL {
  switch (sort) {
    case 'oldest':
      return sql`u.recorded_at ASC, u.id ASC`;
    case 'title_asc':
      return sql`lower(u.title) ASC, u.id ASC`;
    case 'newest':
    default:
      return sql`u.recorded_at DESC, u.id DESC`;
  }
}

function getOuterOrderClause(sort: UnifiedSearchSort): SQL {
  switch (sort) {
    case 'oldest':
      return sql`paged.recorded_at ASC NULLS LAST, paged.id ASC NULLS LAST`;
    case 'title_asc':
      return sql`lower(paged.title) ASC NULLS LAST, paged.id ASC NULLS LAST`;
    case 'newest':
    default:
      return sql`paged.recorded_at DESC NULLS LAST, paged.id DESC NULLS LAST`;
  }
}

type RawSearchResultRow = {
  total_count: number | string;
  clamped_page: number | string;
  id: string | null;
  kind: 'MASUK' | 'KELUAR' | 'DOKUMEN' | null;
  title: string | null;
  letter_number: string | null;
  category_or_type_id: string | null;
  category_or_type_name: string | null;
  badge_color: string | null;
  sender_or_recipient: string | null;
  letter_date: string | null;
  effective_date: string | null;
  recorded_at: Date | string | null;
  notes: string | null;
  file_asset_id: string | null;
  original_filename: string | null;
  mime_type: string | null;
  original_size_bytes: number | string | null;
  stored_size_bytes: number | string | null;
  is_compressed: boolean | null;
};

/**
 * Executes a single parameterized SQL `UNION ALL` across non-deleted `letters` and `other_documents`,
 * supporting case-insensitive keyword search, kind/category/date filters, deterministic sorting,
 * and clamped server-side pagination.
 */
export async function searchArchives(
  params: UnifiedSearchParams = {}
): Promise<{
  items: UnifiedSearchRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const normalized = normalizeSearchParams(params);
  const pattern = normalized.q
    ? `%${escapeLikePattern(normalized.q)}%`
    : undefined;

  const letterConditions: SQL[] = [sql`l.deleted_at IS NULL`];
  if (normalized.kind === 'MASUK' || normalized.kind === 'KELUAR') {
    letterConditions.push(sql`l.letter_type = ${normalized.kind}::letter_type`);
  } else if (normalized.kind === 'DOKUMEN') {
    letterConditions.push(sql`FALSE`);
  }
  if (normalized.categoryOrTypeId) {
    letterConditions.push(
      sql`l.category_id = ${normalized.categoryOrTypeId}::uuid`
    );
  }
  if (normalized.dateFrom) {
    letterConditions.push(sql`l.letter_date >= ${normalized.dateFrom}::date`);
  }
  if (normalized.dateTo) {
    letterConditions.push(sql`l.letter_date <= ${normalized.dateTo}::date`);
  }
  if (pattern) {
    letterConditions.push(sql`(
      l.title ILIKE ${pattern} ESCAPE '\\'
      OR l.letter_number ILIKE ${pattern} ESCAPE '\\'
      OR l.sender_or_recipient ILIKE ${pattern} ESCAPE '\\'
      OR COALESCE(l.notes, '') ILIKE ${pattern} ESCAPE '\\'
    )`);
  }

  const docConditions: SQL[] = [sql`od.deleted_at IS NULL`];
  if (normalized.kind === 'MASUK' || normalized.kind === 'KELUAR') {
    docConditions.push(sql`FALSE`);
  }
  if (normalized.categoryOrTypeId) {
    docConditions.push(
      sql`od.document_type_id = ${normalized.categoryOrTypeId}::uuid`
    );
  }
  if (normalized.dateFrom) {
    docConditions.push(
      sql`(od.recorded_at AT TIME ZONE 'Asia/Jakarta')::date >= ${normalized.dateFrom}::date`
    );
  }
  if (normalized.dateTo) {
    docConditions.push(
      sql`(od.recorded_at AT TIME ZONE 'Asia/Jakarta')::date <= ${normalized.dateTo}::date`
    );
  }
  if (pattern) {
    docConditions.push(sql`(
      od.title ILIKE ${pattern} ESCAPE '\\'
      OR COALESCE(od.notes, '') ILIKE ${pattern} ESCAPE '\\'
    )`);
  }

  const letterWhereSql = sql.join(letterConditions, sql` AND `);
  const docWhereSql = sql.join(docConditions, sql` AND `);
  const innerOrderSql = getInnerOrderClause(normalized.sort);
  const outerOrderSql = getOuterOrderClause(normalized.sort);

  const query = sql`
    WITH unified AS (
      SELECT
        l.id::text AS id,
        l.letter_type::text AS kind,
        l.title AS title,
        l.letter_number AS letter_number,
        l.category_id::text AS category_or_type_id,
        lc.name AS category_or_type_name,
        NULL::text AS badge_color,
        l.sender_or_recipient AS sender_or_recipient,
        to_char(l.letter_date, 'YYYY-MM-DD') AS letter_date,
        to_char(l.letter_date, 'YYYY-MM-DD') AS effective_date,
        l.recorded_at AS recorded_at,
        l.notes AS notes,
        fa.id::text AS file_asset_id,
        fa.original_filename AS original_filename,
        fa.mime_type AS mime_type,
        fa.original_size_bytes AS original_size_bytes,
        fa.stored_size_bytes AS stored_size_bytes,
        fa.is_compressed AS is_compressed
      FROM letters l
      INNER JOIN letter_categories lc ON lc.id = l.category_id
      INNER JOIN file_assets fa ON fa.id = l.file_asset_id
      WHERE ${letterWhereSql}

      UNION ALL

      SELECT
        od.id::text AS id,
        'DOKUMEN'::text AS kind,
        od.title AS title,
        NULL::text AS letter_number,
        od.document_type_id::text AS category_or_type_id,
        dt.name AS category_or_type_name,
        dt.badge_color AS badge_color,
        NULL::text AS sender_or_recipient,
        NULL::text AS letter_date,
        to_char((od.recorded_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS effective_date,
        od.recorded_at AS recorded_at,
        od.notes AS notes,
        fa.id::text AS file_asset_id,
        fa.original_filename AS original_filename,
        fa.mime_type AS mime_type,
        fa.original_size_bytes AS original_size_bytes,
        fa.stored_size_bytes AS stored_size_bytes,
        fa.is_compressed AS is_compressed
      FROM other_documents od
      INNER JOIN document_types dt ON dt.id = od.document_type_id
      INNER JOIN file_assets fa ON fa.id = od.file_asset_id
      WHERE ${docWhereSql}
    ),
    totals AS (
      SELECT count(*)::int AS total_count FROM unified
    ),
    pagination AS (
      SELECT
        total_count,
        GREATEST(
          1,
          LEAST(
            ${normalized.page}::bigint,
            GREATEST(1, CEIL(total_count::numeric / ${normalized.pageSize}::int)::bigint)
          )
        )::int AS clamped_page
      FROM totals
    ),
    paged AS (
      SELECT u.*
      FROM unified u
      ORDER BY ${innerOrderSql}
      LIMIT ${normalized.pageSize}::int
      OFFSET ((SELECT clamped_page FROM pagination) - 1) * ${normalized.pageSize}::int
    )
    SELECT
      p.total_count,
      p.clamped_page,
      paged.id,
      paged.kind,
      paged.title,
      paged.letter_number,
      paged.category_or_type_id,
      paged.category_or_type_name,
      paged.badge_color,
      paged.sender_or_recipient,
      paged.letter_date,
      paged.effective_date,
      paged.recorded_at,
      paged.notes,
      paged.file_asset_id,
      paged.original_filename,
      paged.mime_type,
      paged.original_size_bytes,
      paged.stored_size_bytes,
      paged.is_compressed
    FROM pagination p
    LEFT JOIN paged ON TRUE
    ORDER BY ${outerOrderSql}
  `;

  const result = await db.execute<RawSearchResultRow>(query);
  const rawRows = Array.isArray(result)
    ? (result as RawSearchResultRow[])
    : (result.rows ?? []);

  const firstRow = rawRows[0];
  const total = Number(firstRow?.total_count ?? 0);
  const page = Number(firstRow?.clamped_page ?? normalized.page);

  const items: UnifiedSearchRow[] = [];
  for (const row of rawRows) {
    if (!row.id || !row.kind || !row.file_asset_id) {
      continue;
    }
    items.push({
      id: row.id,
      kind: row.kind,
      title: row.title ?? '',
      letterNumber: row.letter_number ?? null,
      categoryOrTypeId: row.category_or_type_id ?? '',
      categoryOrTypeName: row.category_or_type_name ?? '',
      badgeColor: row.badge_color ?? null,
      senderOrRecipient: row.sender_or_recipient ?? null,
      letterDate: row.letter_date ?? null,
      effectiveDate: row.effective_date ?? '',
      recordedAt: row.recorded_at ? toIsoString(row.recorded_at) : '',
      notes: row.notes ?? null,
      fileAsset: {
        id: row.file_asset_id,
        originalFilename: row.original_filename ?? '',
        mimeType: row.mime_type ?? 'application/octet-stream',
        originalSizeBytes: Number(row.original_size_bytes ?? 0),
        storedSizeBytes: Number(row.stored_size_bytes ?? 0),
        isCompressed: Boolean(row.is_compressed),
      },
    });
  }

  return {
    items,
    total,
    page,
    pageSize: normalized.pageSize,
  };
}
