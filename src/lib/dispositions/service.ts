import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm';
import { db, type Database } from '@/db';
import { likeInsensitive } from '@/lib/db/like';
import { withImmediateTx } from '@/lib/db/tx';
import {
  departments,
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
import type { SessionUser } from '@/lib/auth/session';
import {
  notifyDispositionNew,
  notifyDispositionUpdated,
} from '@/lib/notifications/service';
import { isValidUuid } from '@/lib/upload/file-route-helpers';
import {
  createDispositionSchema,
  isValidStatusTransition,
  updateDispositionStatusSchema,
  type CreateDispositionInput,
  type UpdateDispositionStatusInput,
} from './validation';

export const DEFAULT_DISPOSITION_PAGE_SIZE = 7;
export const MAX_DISPOSITION_PAGE_SIZE = 100;

export type DispositionStatusFilter = 'ALL' | DispositionStatus;

export type DispositionFilterInput = {
  status?: DispositionStatusFilter;
  q?: string;
  offset?: number;
  limit?: number;
};

export type DispositionStatusCounts = {
  all: number;
  belumDibaca: number;
  diproses: number;
  selesai: number;
};

export type DispositionListItem = {
  recipientId: string;
  dispositionId: string;
  letterId: string;
  letterNumber: string;
  letterTitle: string;
  letterDate: string;
  categoryName: string;
  senderOrRecipient: string;
  fileAssetId: string;
  senderUserId: string;
  senderName: string;
  departmentId: string;
  departmentName: string;
  departmentPicName: string;
  instruction: string;
  dueDate: string | null;
  status: DispositionStatus;
  followUpNote: string | null;
  version: number;
  readAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DispositionRecipientDetail = {
  recipientId: string;
  dispositionId: string;
  letter: {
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
    fileAsset: {
      id: string;
      originalFilename: string;
      mimeType: string;
      originalSizeBytes: number;
      storedSizeBytes: number;
      isCompressed: boolean;
    };
  };
  senderUserId: string;
  senderName: string;
  departmentId: string;
  departmentName: string;
  departmentPicName: string;
  instruction: string;
  dueDate: string | null;
  status: DispositionStatus;
  followUpNote: string | null;
  version: number;
  readAt: string | null;
  completedAt: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ActionableDispositionItem = {
  recipientId: string;
  dispositionId: string;
  letterId: string;
  letterNumber: string;
  letterTitle: string;
  senderUserId: string;
  senderName: string;
  departmentId: string;
  departmentName: string;
  instruction: string;
  dueDate: string | null;
  status: DispositionStatus;
  version: number;
  createdAt: string;
};

export type CreatedDispositionResult = {
  disposition: {
    id: string;
    letterId: string;
    senderUserId: string;
    instruction: string;
    dueDate: string | null;
    createdAt: string;
  };
  recipients: Array<{
    id: string;
    dispositionId: string;
    departmentId: string;
    departmentName: string;
    departmentPicName: string;
    status: DispositionStatus;
    version: number;
  }>;
};

/**
 * Error thrown when disposition payload or query params fail validation.
 */
export class DispositionValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DispositionValidationError';
  }
}

/**
 * Error thrown when a `BAGIAN` user attempts to view or modify another department's disposition.
 */
export class DispositionForbiddenError extends Error {
  constructor(
    message: string = 'Anda tidak memiliki akses ke disposisi bagian lain'
  ) {
    super(message);
    this.name = 'DispositionForbiddenError';
  }
}

/**
 * Error thrown when a target letter or disposition recipient is missing or soft-deleted.
 */
export class DispositionNotFoundError extends Error {
  constructor(message: string = 'Disposisi tidak ditemukan') {
    super(message);
    this.name = 'DispositionNotFoundError';
  }
}

/**
 * Error thrown when optimistic locking version check fails due to a concurrent update.
 */
export class DispositionVersionConflictError extends Error {
  constructor(
    message: string = 'Status disposisi telah diperbarui pengguna lain, silakan muat ulang'
  ) {
    super(message);
    this.name = 'DispositionVersionConflictError';
  }
}

/**
 * Maps disposition domain errors to HTTP status codes and safe messages.
 */
export function getDispositionErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof DispositionValidationError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof DispositionForbiddenError) {
    return { status: 403, message: error.message };
  }
  if (error instanceof DispositionNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (error instanceof DispositionVersionConflictError) {
    return { status: 409, message: error.message };
  }
  return null;
}

type DbExecutor = Pick<Database, 'select' | 'insert' | 'update'>;

const VALID_STATUS_FILTERS = new Set<DispositionStatusFilter>([
  'ALL',
  'BELUM_DIBACA',
  'DIPROSES',
  'SELESAI',
]);

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function assertDepartmentAccess(
  user: SessionUser,
  targetDepartmentId: string
): void {
  if (
    user.role === 'BAGIAN' &&
    (!user.departmentId || user.departmentId !== targetDepartmentId)
  ) {
    throw new DispositionForbiddenError();
  }
}

function getScopedDepartmentId(user: SessionUser): {
  restrictedEmpty: boolean;
  departmentId?: string;
} {
  if (user.role !== 'BAGIAN') {
    return { restrictedEmpty: false };
  }
  if (!user.departmentId) {
    return { restrictedEmpty: true };
  }
  return { restrictedEmpty: false, departmentId: user.departmentId };
}

/**
 * Parses and validates URL query parameters for `GET /api/dispositions`.
 */
export function parseDispositionFilterParams(
  searchParams: URLSearchParams
): {
  status: DispositionStatusFilter;
  q?: string;
  offset: number;
  limit: number;
} {
  const rawStatus = (searchParams.get('status')?.trim() ||
    'ALL') as DispositionStatusFilter;
  if (!VALID_STATUS_FILTERS.has(rawStatus)) {
    throw new DispositionValidationError('Filter status disposisi tidak valid');
  }

  const rawQuery = searchParams.get('q')?.trim();
  const q = rawQuery && rawQuery.length > 0 ? rawQuery : undefined;

  const rawOffset = searchParams.get('offset')?.trim();
  let offset = 0;
  if (rawOffset) {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      throw new DispositionValidationError(
        'Offset harus bilangan bulat minimal 0'
      );
    }
    offset = parsedOffset;
  }

  const rawLimit = searchParams.get('limit')?.trim();
  let limit = DEFAULT_DISPOSITION_PAGE_SIZE;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > MAX_DISPOSITION_PAGE_SIZE
    ) {
      throw new DispositionValidationError(
        `Batas data harus bilangan bulat antara 1 dan ${MAX_DISPOSITION_PAGE_SIZE}`
      );
    }
    limit = parsedLimit;
  }

  return { status: rawStatus, q, offset, limit };
}

function normalizeFilterInput(params: DispositionFilterInput): {
  status: DispositionStatusFilter;
  q?: string;
  offset: number;
  limit: number;
} {
  const status = params.status ?? 'ALL';
  if (!VALID_STATUS_FILTERS.has(status)) {
    throw new DispositionValidationError('Filter status disposisi tidak valid');
  }
  const offset = params.offset ?? 0;
  if (!Number.isInteger(offset) || offset < 0) {
    throw new DispositionValidationError('Offset harus bilangan bulat minimal 0');
  }
  const limit = params.limit ?? DEFAULT_DISPOSITION_PAGE_SIZE;
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_DISPOSITION_PAGE_SIZE
  ) {
    throw new DispositionValidationError(
      `Batas data harus bilangan bulat antara 1 dan ${MAX_DISPOSITION_PAGE_SIZE}`
    );
  }
  const trimmedQ = params.q?.trim();
  return {
    status,
    q: trimmedQ && trimmedQ.length > 0 ? trimmedQ : undefined,
    offset,
    limit,
  };
}

/**
 * Creates a disposition on an active `Surat Masuk`, expanding `'ALL'` to all departments,
 * emitting `DISPOSITION_NEW` notifications, and writing a `DISPOSITION_SENT` audit entry inside one transaction.
 */
export async function createDisposition(
  input: CreateDispositionInput,
  actorUser: SessionUser
): Promise<CreatedDispositionResult> {
  const parsed = createDispositionSchema.safeParse(input);
  if (!parsed.success) {
    throw new DispositionValidationError(
      parsed.error.issues[0]?.message ?? 'Data disposisi tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const [letter] = await tx
      .select({
        id: letters.id,
        letterType: letters.letterType,
        letterNumber: letters.letterNumber,
        title: letters.title,
      })
      .from(letters)
      .where(and(eq(letters.id, data.letterId), isNull(letters.deletedAt)))
      .limit(1);

    if (!letter) {
      throw new DispositionNotFoundError('Surat tidak ditemukan');
    }
    if (letter.letterType !== 'MASUK') {
      throw new DispositionValidationError(
        'Disposisi hanya dapat dibuat untuk Surat Masuk aktif'
      );
    }

    let targetDepts: Array<{ id: string; name: string; picName: string }>;
    if (
      data.recipientDepartmentIds.length === 1 &&
      data.recipientDepartmentIds[0] === 'ALL'
    ) {
      targetDepts = await tx
        .select({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        })
        .from(departments)
        .orderBy(asc(departments.name));

      if (targetDepts.length === 0) {
        throw new DispositionValidationError(
          'Belum ada bagian penerima yang terdaftar'
        );
      }
    } else {
      const uniqueIds = Array.from(
        new Set(data.recipientDepartmentIds.map((id) => id.toLowerCase()))
      );
      const foundDepts = await tx
        .select({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        })
        .from(departments)
        .where(inArray(departments.id, uniqueIds));

      if (foundDepts.length !== uniqueIds.length) {
        throw new DispositionValidationError(
          'Sebagian bagian penerima tidak ditemukan'
        );
      }

      const deptById = new Map(
        foundDepts.map((dept) => [dept.id.toLowerCase(), dept])
      );
      targetDepts = uniqueIds.map((id) => {
        const dept = deptById.get(id);
        if (!dept) {
          throw new DispositionValidationError(
            'Sebagian bagian penerima tidak ditemukan'
          );
        }
        return dept;
      });
    }

    const [createdDisposition] = await tx
      .insert(dispositions)
      .values({
        letterId: letter.id,
        senderUserId: actorUser.id,
        instruction: data.instruction,
        dueDate: data.dueDate ?? null,
      })
      .returning();

    if (!createdDisposition) {
      throw new Error('Gagal menyimpan disposisi');
    }

    const insertedRecipients = await tx
      .insert(dispositionRecipients)
      .values(
        targetDepts.map((dept) => ({
          dispositionId: createdDisposition.id,
          departmentId: dept.id,
          status: 'BELUM_DIBACA' as const,
          version: 1,
        }))
      )
      .returning();

    await notifyDispositionNew(
      {
        recipientEntries: insertedRecipients.map((recipient) => ({
          recipientId: recipient.id,
          departmentId: recipient.departmentId,
        })),
        letterNumber: letter.letterNumber,
        letterTitle: letter.title,
        senderName: actorUser.fullName,
        instruction: createdDisposition.instruction,
      },
      tx
    );

    await recordAuditLog(
      {
        actorUserId: actorUser.id,
        action: 'DISPOSITION_SENT',
        entityType: 'disposition',
        entityId: createdDisposition.id,
        metadata: {
          letterId: letter.id,
          letterNumber: letter.letterNumber,
          recipientCount: insertedRecipients.length,
          departmentIds: targetDepts.map((dept) => dept.id),
          dueDate: createdDisposition.dueDate,
        },
      },
      tx
    );

    const deptMap = new Map(targetDepts.map((dept) => [dept.id, dept]));

    return {
      disposition: {
        id: createdDisposition.id,
        letterId: createdDisposition.letterId,
        senderUserId: createdDisposition.senderUserId,
        instruction: createdDisposition.instruction,
        dueDate: createdDisposition.dueDate,
        createdAt: toIsoString(createdDisposition.createdAt),
      },
      recipients: insertedRecipients.map((recipient) => {
        const dept = deptMap.get(recipient.departmentId);
        return {
          id: recipient.id,
          dispositionId: recipient.dispositionId,
          departmentId: recipient.departmentId,
          departmentName: dept?.name ?? '',
          departmentPicName: dept?.picName ?? '',
          status: recipient.status,
          version: recipient.version,
        };
      }),
    };
  });
}

/**
 * Lists disposition recipients with status counts, search, and load-more pagination (`FR-015`).
 */
export async function listDispositions(
  params: DispositionFilterInput,
  user: SessionUser
): Promise<{
  items: DispositionListItem[];
  total: number;
  hasMore: boolean;
  counts: DispositionStatusCounts;
}> {
  const normalized = normalizeFilterInput(params);
  const scope = getScopedDepartmentId(user);
  if (scope.restrictedEmpty) {
    return {
      items: [],
      total: 0,
      hasMore: false,
      counts: { all: 0, belumDibaca: 0, diproses: 0, selesai: 0 },
    };
  }

  const baseConditions = [isNull(letters.deletedAt)];
  if (scope.departmentId) {
    baseConditions.push(
      eq(dispositionRecipients.departmentId, scope.departmentId)
    );
  }
  const baseWhere = and(...baseConditions);

  const countRows = await db
    .select({
      status: dispositionRecipients.status,
      count: sql<number>`CAST(count(*) AS INTEGER)`,
    })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .innerJoin(letters, eq(dispositions.letterId, letters.id))
    .where(baseWhere)
    .groupBy(dispositionRecipients.status);

  let belumDibaca = 0;
  let diproses = 0;
  let selesai = 0;
  for (const row of countRows) {
    const countValue = Number(row.count ?? 0);
    if (row.status === 'BELUM_DIBACA') belumDibaca = countValue;
    else if (row.status === 'DIPROSES') diproses = countValue;
    else if (row.status === 'SELESAI') selesai = countValue;
  }

  const counts: DispositionStatusCounts = {
    all: belumDibaca + diproses + selesai,
    belumDibaca,
    diproses,
    selesai,
  };

  const listConditions = [...baseConditions];
  if (normalized.status !== 'ALL') {
    listConditions.push(eq(dispositionRecipients.status, normalized.status));
  }
  if (normalized.q) {
    const pattern = `%${escapeLikePattern(normalized.q)}%`;
    const predicate = or(
      likeInsensitive(letters.letterNumber, pattern),
      likeInsensitive(letters.title, pattern),
      likeInsensitive(departments.name, pattern)
    );
    if (predicate) {
      listConditions.push(predicate);
    }
  }
  const listWhere = and(...listConditions);

  const [totalRow] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .innerJoin(letters, eq(dispositions.letterId, letters.id))
    .innerJoin(
      departments,
      eq(dispositionRecipients.departmentId, departments.id)
    )
    .where(listWhere);

  const total = Number(totalRow?.count ?? 0);
  if (total === 0 || normalized.offset >= total) {
    return {
      items: [],
      total,
      hasMore: false,
      counts,
    };
  }

  const rows = await db
    .select({
      recipientId: dispositionRecipients.id,
      dispositionId: dispositionRecipients.dispositionId,
      letterId: letters.id,
      letterNumber: letters.letterNumber,
      letterTitle: letters.title,
      letterDate: letters.letterDate,
      categoryName: letterCategories.name,
      senderOrRecipient: letters.senderOrRecipient,
      fileAssetId: letters.fileAssetId,
      senderUserId: dispositions.senderUserId,
      senderName: users.fullName,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentPicName: departments.picName,
      instruction: dispositions.instruction,
      dueDate: dispositions.dueDate,
      status: dispositionRecipients.status,
      followUpNote: dispositionRecipients.followUpNote,
      version: dispositionRecipients.version,
      readAt: dispositionRecipients.readAt,
      completedAt: dispositionRecipients.completedAt,
      createdAt: dispositions.createdAt,
      updatedAt: dispositionRecipients.updatedAt,
    })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .innerJoin(letters, eq(dispositions.letterId, letters.id))
    .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
    .innerJoin(
      departments,
      eq(dispositionRecipients.departmentId, departments.id)
    )
    .innerJoin(users, eq(dispositions.senderUserId, users.id))
    .where(listWhere)
    .orderBy(
      desc(dispositions.createdAt),
      asc(departments.name),
      desc(dispositionRecipients.id)
    )
    .limit(normalized.limit)
    .offset(normalized.offset);

  const items: DispositionListItem[] = rows.map((row) => ({
    recipientId: row.recipientId,
    dispositionId: row.dispositionId,
    letterId: row.letterId,
    letterNumber: row.letterNumber,
    letterTitle: row.letterTitle,
    letterDate: row.letterDate,
    categoryName: row.categoryName,
    senderOrRecipient: row.senderOrRecipient,
    fileAssetId: row.fileAssetId,
    senderUserId: row.senderUserId,
    senderName: row.senderName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    departmentPicName: row.departmentPicName,
    instruction: row.instruction,
    dueDate: row.dueDate,
    status: row.status,
    followUpNote: row.followUpNote,
    version: row.version,
    readAt: row.readAt ? toIsoString(row.readAt) : null,
    completedAt: row.completedAt ? toIsoString(row.completedAt) : null,
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  }));

  return {
    items,
    total,
    hasMore: normalized.offset + items.length < total,
    counts,
  };
}

async function fetchDispositionRecipientDetail(
  recipientId: string,
  executor: DbExecutor = db
): Promise<DispositionRecipientDetail> {
  const [row] = await executor
    .select({
      recipientId: dispositionRecipients.id,
      dispositionId: dispositionRecipients.dispositionId,
      letterId: letters.id,
      letterType: letters.letterType,
      letterNumber: letters.letterNumber,
      letterTitle: letters.title,
      categoryId: letters.categoryId,
      categoryName: letterCategories.name,
      senderOrRecipient: letters.senderOrRecipient,
      letterDate: letters.letterDate,
      letterRecordedAt: letters.recordedAt,
      letterNotes: letters.notes,
      fileAssetId: fileAssets.id,
      originalFilename: fileAssets.originalFilename,
      mimeType: fileAssets.mimeType,
      originalSizeBytes: fileAssets.originalSizeBytes,
      storedSizeBytes: fileAssets.storedSizeBytes,
      isCompressed: fileAssets.isCompressed,
      senderUserId: dispositions.senderUserId,
      senderName: users.fullName,
      departmentId: departments.id,
      departmentName: departments.name,
      departmentPicName: departments.picName,
      instruction: dispositions.instruction,
      dueDate: dispositions.dueDate,
      status: dispositionRecipients.status,
      followUpNote: dispositionRecipients.followUpNote,
      version: dispositionRecipients.version,
      readAt: dispositionRecipients.readAt,
      completedAt: dispositionRecipients.completedAt,
      updatedBy: dispositionRecipients.updatedBy,
      createdAt: dispositions.createdAt,
      updatedAt: dispositionRecipients.updatedAt,
    })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .innerJoin(
      letters,
      and(eq(dispositions.letterId, letters.id), isNull(letters.deletedAt))
    )
    .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
    .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
    .innerJoin(
      departments,
      eq(dispositionRecipients.departmentId, departments.id)
    )
    .innerJoin(users, eq(dispositions.senderUserId, users.id))
    .where(eq(dispositionRecipients.id, recipientId))
    .limit(1);

  if (!row) {
    throw new DispositionNotFoundError();
  }

  return {
    recipientId: row.recipientId,
    dispositionId: row.dispositionId,
    letter: {
      id: row.letterId,
      letterType: row.letterType,
      letterNumber: row.letterNumber,
      title: row.letterTitle,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      senderOrRecipient: row.senderOrRecipient,
      letterDate: row.letterDate,
      recordedAt: toIsoString(row.letterRecordedAt),
      notes: row.letterNotes,
      fileAsset: {
        id: row.fileAssetId,
        originalFilename: row.originalFilename,
        mimeType: row.mimeType,
        originalSizeBytes: row.originalSizeBytes,
        storedSizeBytes: row.storedSizeBytes,
        isCompressed: row.isCompressed,
      },
    },
    senderUserId: row.senderUserId,
    senderName: row.senderName,
    departmentId: row.departmentId,
    departmentName: row.departmentName,
    departmentPicName: row.departmentPicName,
    instruction: row.instruction,
    dueDate: row.dueDate,
    status: row.status,
    followUpNote: row.followUpNote,
    version: row.version,
    readAt: row.readAt ? toIsoString(row.readAt) : null,
    completedAt: row.completedAt ? toIsoString(row.completedAt) : null,
    updatedBy: row.updatedBy,
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  };
}

/**
 * Fetches full detail for a disposition recipient, enforcing `BAGIAN` ownership and excluding soft-deleted letters.
 */
export async function getDispositionRecipientDetail(
  recipientId: string,
  user: SessionUser
): Promise<DispositionRecipientDetail> {
  if (!isValidUuid(recipientId)) {
    throw new DispositionValidationError('ID disposisi tidak valid');
  }

  const detail = await fetchDispositionRecipientDetail(recipientId, db);
  assertDepartmentAccess(user, detail.departmentId);
  return detail;
}

/**
 * Updates disposition recipient status and optional follow-up note using optimistic `version` locking,
 * notifying the sender and recording `DISPOSITION_UPDATED` in `audit_logs`.
 */
export async function updateDispositionRecipient(
  recipientId: string,
  payload: UpdateDispositionStatusInput,
  user: SessionUser
): Promise<DispositionRecipientDetail> {
  if (!isValidUuid(recipientId)) {
    throw new DispositionValidationError('ID disposisi tidak valid');
  }

  const parsed = updateDispositionStatusSchema.safeParse(payload);
  if (!parsed.success) {
    throw new DispositionValidationError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan disposisi tidak valid'
    );
  }
  const data = parsed.data;

  return withImmediateTx(db, async (tx) => {
    const [existing] = await tx
      .select({
        recipientId: dispositionRecipients.id,
        dispositionId: dispositionRecipients.dispositionId,
        departmentId: dispositionRecipients.departmentId,
        departmentName: departments.name,
        status: dispositionRecipients.status,
        followUpNote: dispositionRecipients.followUpNote,
        version: dispositionRecipients.version,
        readAt: dispositionRecipients.readAt,
        completedAt: dispositionRecipients.completedAt,
        letterId: letters.id,
        letterNumber: letters.letterNumber,
        letterTitle: letters.title,
        senderUserId: dispositions.senderUserId,
      })
      .from(dispositionRecipients)
      .innerJoin(
        dispositions,
        eq(dispositionRecipients.dispositionId, dispositions.id)
      )
      .innerJoin(
        letters,
        and(eq(dispositions.letterId, letters.id), isNull(letters.deletedAt))
      )
      .innerJoin(
        departments,
        eq(dispositionRecipients.departmentId, departments.id)
      )
      .where(eq(dispositionRecipients.id, recipientId))
      .limit(1);

    if (!existing) {
      throw new DispositionNotFoundError();
    }

    assertDepartmentAccess(user, existing.departmentId);

    if (!isValidStatusTransition(existing.status, data.status)) {
      throw new DispositionValidationError(
        'Transisi status disposisi tidak valid'
      );
    }

    const now = new Date();
    const nextFollowUpNote =
      data.followUpNote !== undefined
        ? data.followUpNote
        : existing.followUpNote;

    const [updated] = await tx
      .update(dispositionRecipients)
      .set({
        status: data.status,
        followUpNote: nextFollowUpNote,
        version: sql`${dispositionRecipients.version} + 1`,
        readAt:
          existing.readAt ?? (data.status !== 'BELUM_DIBACA' ? now : null),
        completedAt: data.status === 'SELESAI' ? now : null,
        updatedBy: user.id,
        updatedAt: now,
      })
      .where(
        and(
          eq(dispositionRecipients.id, recipientId),
          eq(dispositionRecipients.version, data.expectedVersion)
        )
      )
      .returning();

    if (!updated) {
      throw new DispositionVersionConflictError();
    }

    if (existing.senderUserId !== user.id) {
      await notifyDispositionUpdated(
        {
          recipientId: updated.id,
          senderUserId: existing.senderUserId,
          actorName: user.fullName,
          departmentName: existing.departmentName,
          letterNumber: existing.letterNumber,
          status: updated.status,
        },
        tx
      );
    }

    await recordAuditLog(
      {
        actorUserId: user.id,
        action: 'DISPOSITION_UPDATED',
        entityType: 'disposition_recipient',
        entityId: updated.id,
        metadata: {
          dispositionId: existing.dispositionId,
          letterId: existing.letterId,
          letterNumber: existing.letterNumber,
          departmentId: existing.departmentId,
          previousStatus: existing.status,
          nextStatus: updated.status,
          previousVersion: existing.version,
          nextVersion: updated.version,
          hasFollowUpNote: Boolean(updated.followUpNote),
        },
      },
      tx
    );

    return fetchDispositionRecipientDetail(recipientId, tx);
  });
}

/**
 * Counts unread (`BELUM_DIBACA`) disposition recipients for active letters, scoped for `BAGIAN` users.
 */
export async function getUnreadDispositionCount(
  user: SessionUser
): Promise<number> {
  const scope = getScopedDepartmentId(user);
  if (scope.restrictedEmpty) {
    return 0;
  }

  const conditions = [
    isNull(letters.deletedAt),
    eq(dispositionRecipients.status, 'BELUM_DIBACA'),
  ];
  if (scope.departmentId) {
    conditions.push(eq(dispositionRecipients.departmentId, scope.departmentId));
  }

  const [row] = await db
    .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
    .from(dispositionRecipients)
    .innerJoin(
      dispositions,
      eq(dispositionRecipients.dispositionId, dispositions.id)
    )
    .innerJoin(letters, eq(dispositions.letterId, letters.id))
    .where(and(...conditions));

  return Number(row?.count ?? 0);
}

/**
 * Returns top actionable (`BELUM_DIBACA` or `DIPROSES`) dispositions ordered unread-first then newest-first.
 */
export async function listRecentActionableDispositions(
  user: SessionUser,
  limit: number = 2
): Promise<{
  totalActionable: number;
  items: ActionableDispositionItem[];
}> {
  const scope = getScopedDepartmentId(user);
  if (scope.restrictedEmpty) {
    return { totalActionable: 0, items: [] };
  }

  const safeLimit = Math.min(20, Math.max(1, Math.trunc(limit)));
  const conditions = [
    isNull(letters.deletedAt),
    inArray(dispositionRecipients.status, ['BELUM_DIBACA', 'DIPROSES']),
  ];
  if (scope.departmentId) {
    conditions.push(eq(dispositionRecipients.departmentId, scope.departmentId));
  }
  const whereClause = and(...conditions);

  const [countRows, rows] = await Promise.all([
    db
      .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
      .from(dispositionRecipients)
      .innerJoin(
        dispositions,
        eq(dispositionRecipients.dispositionId, dispositions.id)
      )
      .innerJoin(letters, eq(dispositions.letterId, letters.id))
      .where(whereClause),
    db
      .select({
        recipientId: dispositionRecipients.id,
        dispositionId: dispositionRecipients.dispositionId,
        letterId: letters.id,
        letterNumber: letters.letterNumber,
        letterTitle: letters.title,
        senderUserId: dispositions.senderUserId,
        senderName: users.fullName,
        departmentId: departments.id,
        departmentName: departments.name,
        instruction: dispositions.instruction,
        dueDate: dispositions.dueDate,
        status: dispositionRecipients.status,
        version: dispositionRecipients.version,
        createdAt: dispositions.createdAt,
      })
      .from(dispositionRecipients)
      .innerJoin(
        dispositions,
        eq(dispositionRecipients.dispositionId, dispositions.id)
      )
      .innerJoin(letters, eq(dispositions.letterId, letters.id))
      .innerJoin(
        departments,
        eq(dispositionRecipients.departmentId, departments.id)
      )
      .innerJoin(users, eq(dispositions.senderUserId, users.id))
      .where(whereClause)
      .orderBy(
        sql`CASE WHEN ${dispositionRecipients.status} = 'BELUM_DIBACA' THEN 0 ELSE 1 END ASC`,
        desc(dispositions.createdAt),
        desc(dispositionRecipients.id)
      )
      .limit(safeLimit),
  ]);

  return {
    totalActionable: Number(countRows[0]?.count ?? 0),
    items: rows.map((row) => ({
      recipientId: row.recipientId,
      dispositionId: row.dispositionId,
      letterId: row.letterId,
      letterNumber: row.letterNumber,
      letterTitle: row.letterTitle,
      senderUserId: row.senderUserId,
      senderName: row.senderName,
      departmentId: row.departmentId,
      departmentName: row.departmentName,
      instruction: row.instruction,
      dueDate: row.dueDate,
      status: row.status,
      version: row.version,
      createdAt: toIsoString(row.createdAt),
    })),
  };
}
