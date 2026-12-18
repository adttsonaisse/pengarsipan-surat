import bcrypt from 'bcryptjs';
import { and, asc, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import {
  departments,
  dispositionRecipients,
  sessions,
  users,
  type UserRole,
} from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { isValidUuid } from '@/lib/upload/file-route-helpers';
import { assertNotRemovingLastAdmin, LastAdminGuardError } from './guards';

const BCRYPT_COST = 10;
const USER_ROLE_VALUES = ['ADMIN', 'STAF_TU', 'PIMPINAN', 'BAGIAN'] as const;

const DEPARTMENT_IN_USE_MESSAGE =
  'Bagian tidak dapat dihapus karena masih digunakan oleh pengguna atau disposisi';

const trimmedNameSchema = (label: string) =>
  z
    .string(`${label} wajib diisi`)
    .transform((value) => value.trim().replace(/\s+/g, ' '))
    .refine((value) => value.length >= 1, `${label} wajib diisi`)
    .refine((value) => value.length <= 150, `${label} maksimal 150 karakter`);

const optionalDepartmentIdSchema = z
  .string('ID bagian tidak valid')
  .trim()
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined) {
      return undefined;
    }
    if (value === null || value === '') {
      return null;
    }
    return value.toLowerCase();
  })
  .refine(
    (value) => value === undefined || value === null || isValidUuid(value),
    'ID bagian tidak valid'
  );

const emailSchema = z
  .string('Email wajib diisi')
  .trim()
  .toLowerCase()
  .min(1, 'Email wajib diisi')
  .email('Format email tidak valid')
  .max(255, 'Email maksimal 255 karakter');

const passwordSchema = z
  .string('Kata sandi wajib diisi')
  .min(8, 'Kata sandi minimal 8 karakter')
  .max(128, 'Kata sandi maksimal 128 karakter');

export const createDepartmentSchema = z.object({
  name: trimmedNameSchema('Nama bagian'),
  picName: trimmedNameSchema('Nama pejabat PIC'),
});

export const updateDepartmentSchema = z
  .object({
    name: trimmedNameSchema('Nama bagian').optional(),
    picName: trimmedNameSchema('Nama pejabat PIC').optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    'Tidak ada data bagian yang diperbarui'
  );

export const createUserSchema = z
  .object({
    fullName: trimmedNameSchema('Nama lengkap'),
    email: emailSchema,
    password: passwordSchema,
    jobTitle: trimmedNameSchema('Jabatan'),
    role: z.enum(USER_ROLE_VALUES, 'Peran pengguna tidak valid'),
    departmentId: optionalDepartmentIdSchema,
    isActive: z.boolean('Status aktif tidak valid').optional().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.role === 'BAGIAN' && !data.departmentId) {
      ctx.addIssue({
        code: 'custom',
        path: ['departmentId'],
        message: 'Bagian wajib dipilih untuk peran BAGIAN',
      });
    }
  });

export const updateUserSchema = z
  .object({
    fullName: trimmedNameSchema('Nama lengkap').optional(),
    email: emailSchema.optional(),
    password: z
      .union([passwordSchema, z.null()])
      .optional()
      .transform((value) => (value === null ? undefined : value)),
    jobTitle: trimmedNameSchema('Jabatan').optional(),
    role: z.enum(USER_ROLE_VALUES, 'Peran pengguna tidak valid').optional(),
    departmentId: optionalDepartmentIdSchema,
    isActive: z.boolean('Status aktif tidak valid').optional(),
  })
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    'Tidak ada data pengguna yang diperbarui'
  );

export type CreateDepartmentInput = z.input<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.input<typeof updateDepartmentSchema>;
export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;

export type DepartmentItem = {
  id: string;
  name: string;
  picName: string;
  userCount: number;
  dispositionCount: number;
};

export type UserItem = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string;
  role: UserRole;
  departmentId: string | null;
  departmentName: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

/**
 * Error thrown when admin user or department input fails validation rules.
 */
export class AdminValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminValidationError';
  }
}

/**
 * Error thrown when a target department or user does not exist.
 */
export class AdminNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminNotFoundError';
  }
}

/**
 * Error thrown when a department or user mutation violates uniqueness or FK constraints.
 */
export class AdminConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminConflictError';
  }
}

/**
 * Maps admin domain errors to HTTP status codes and safe messages.
 */
export function getAdminErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (
    error instanceof AdminValidationError ||
    error instanceof LastAdminGuardError
  ) {
    return { status: 400, message: error.message };
  }
  if (error instanceof AdminNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (error instanceof AdminConflictError) {
    return { status: 409, message: error.message };
  }
  return null;
}

function hasPgErrorCode(error: unknown, targetCode: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth += 1) {
    const record = current as { code?: unknown; cause?: unknown };
    if (record.code === targetCode) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

const SAFE_USER_COLUMNS = {
  id: users.id,
  fullName: users.fullName,
  email: users.email,
  jobTitle: users.jobTitle,
  role: users.role,
  departmentId: users.departmentId,
  isActive: users.isActive,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

type SafeUserRow = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string;
  role: UserRole;
  departmentId: string | null;
  isActive: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
};

function toUserItem(row: SafeUserRow, departmentName: string | null): UserItem {
  return {
    id: row.id,
    fullName: row.fullName,
    email: row.email,
    jobTitle: row.jobTitle,
    role: row.role,
    departmentId: row.departmentId,
    departmentName,
    isActive: row.isActive,
    createdAt: toIsoString(row.createdAt),
    updatedAt: toIsoString(row.updatedAt),
  };
}

type AdminTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function assertUniqueDepartmentName(
  tx: AdminTx,
  name: string,
  excludeId?: string
): Promise<void> {
  const normalizedPredicate = eq(
    sql`lower(trim(${departments.name}))`,
    name.toLowerCase()
  );
  const whereClause = excludeId
    ? and(normalizedPredicate, ne(departments.id, excludeId))
    : normalizedPredicate;

  const [duplicate] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(whereClause)
    .limit(1);

  if (duplicate) {
    throw new AdminConflictError('Nama bagian sudah ada');
  }
}

async function assertUniqueUserEmail(
  tx: AdminTx,
  email: string,
  excludeId?: string
): Promise<void> {
  const normalizedPredicate = eq(sql`lower(trim(${users.email}))`, email);
  const whereClause = excludeId
    ? and(normalizedPredicate, ne(users.id, excludeId))
    : normalizedPredicate;

  const [duplicate] = await tx
    .select({ id: users.id })
    .from(users)
    .where(whereClause)
    .limit(1);

  if (duplicate) {
    throw new AdminConflictError('Email sudah terdaftar');
  }
}

async function resolveVerifiedDepartmentName(
  tx: AdminTx,
  role: UserRole,
  departmentId: string | null
): Promise<string | null> {
  if (role === 'BAGIAN' && !departmentId) {
    throw new AdminValidationError('Bagian wajib dipilih untuk peran BAGIAN');
  }
  if (!departmentId) {
    return null;
  }

  const [dept] = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.id, departmentId))
    .limit(1);

  if (!dept) {
    throw new AdminValidationError('Bagian tidak ditemukan');
  }
  return dept.name;
}

/**
 * Lists all departments alphabetically with linked user and disposition recipient counts.
 */
export async function listDepartments(): Promise<DepartmentItem[]> {
  const rows = await db
    .select({
      id: departments.id,
      name: departments.name,
      picName: departments.picName,
      userCount: sql<number>`count(distinct ${users.id})::int`,
      dispositionCount: sql<number>`count(distinct ${dispositionRecipients.id})::int`,
    })
    .from(departments)
    .leftJoin(users, eq(users.departmentId, departments.id))
    .leftJoin(
      dispositionRecipients,
      eq(dispositionRecipients.departmentId, departments.id)
    )
    .groupBy(departments.id, departments.name, departments.picName)
    .orderBy(asc(departments.name));

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    picName: row.picName,
    userCount: Number(row.userCount ?? 0),
    dispositionCount: Number(row.dispositionCount ?? 0),
  }));
}

/**
 * Creates a new department with case-insensitive unique name enforcement and audit logging.
 */
export async function createDepartment(
  input: CreateDepartmentInput,
  actorUserId: string
): Promise<DepartmentItem> {
  const parsed = createDepartmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminValidationError(
      parsed.error.issues[0]?.message ?? 'Data bagian tidak valid'
    );
  }
  const data = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      await assertUniqueDepartmentName(tx, data.name);

      const [created] = await tx
        .insert(departments)
        .values({
          name: data.name,
          picName: data.picName,
        })
        .returning({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        });

      if (!created) {
        throw new Error('Gagal menyimpan data bagian');
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'DEPARTMENT_CREATED',
          entityType: 'department',
          entityId: created.id,
          metadata: {
            name: created.name,
            picName: created.picName,
          },
        },
        tx
      );

      return {
        id: created.id,
        name: created.name,
        picName: created.picName,
        userCount: 0,
        dispositionCount: 0,
      };
    });
  } catch (error) {
    if (hasPgErrorCode(error, '23505')) {
      throw new AdminConflictError('Nama bagian sudah ada');
    }
    throw error;
  }
}

/**
 * Updates a department's name or PIC while enforcing case-insensitive uniqueness inside a transaction.
 */
export async function updateDepartment(
  id: string,
  input: UpdateDepartmentInput,
  actorUserId: string
): Promise<DepartmentItem> {
  if (!isValidUuid(id)) {
    throw new AdminValidationError('ID bagian tidak valid');
  }
  const normalizedId = id.toLowerCase();

  const parsed = updateDepartmentSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminValidationError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan bagian tidak valid'
    );
  }
  const data = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        })
        .from(departments)
        .where(eq(departments.id, normalizedId))
        .limit(1);

      if (!existing) {
        throw new AdminNotFoundError('Bagian tidak ditemukan');
      }

      if (data.name !== undefined) {
        await assertUniqueDepartmentName(tx, data.name, normalizedId);
      }

      const [updated] = await tx
        .update(departments)
        .set({
          name: data.name ?? existing.name,
          picName: data.picName ?? existing.picName,
          updatedAt: new Date(),
        })
        .where(eq(departments.id, normalizedId))
        .returning({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        });

      if (!updated) {
        throw new AdminNotFoundError('Bagian tidak ditemukan');
      }

      const [[userCountRow], [dispCountRow]] = await Promise.all([
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .where(eq(users.departmentId, normalizedId)),
        tx
          .select({ count: sql<number>`count(*)::int` })
          .from(dispositionRecipients)
          .where(eq(dispositionRecipients.departmentId, normalizedId)),
      ]);

      await recordAuditLog(
        {
          actorUserId,
          action: 'DEPARTMENT_UPDATED',
          entityType: 'department',
          entityId: normalizedId,
          metadata: {
            previousName: existing.name,
            nextName: updated.name,
            previousPicName: existing.picName,
            nextPicName: updated.picName,
          },
        },
        tx
      );

      return {
        id: updated.id,
        name: updated.name,
        picName: updated.picName,
        userCount: Number(userCountRow?.count ?? 0),
        dispositionCount: Number(dispCountRow?.count ?? 0),
      };
    });
  } catch (error) {
    if (hasPgErrorCode(error, '23505')) {
      throw new AdminConflictError('Nama bagian sudah ada');
    }
    throw error;
  }
}

/**
 * Deletes an unreferenced department, returning 409 Conflict if referenced by users or dispositions.
 */
export async function deleteDepartment(
  id: string,
  actorUserId: string
): Promise<void> {
  if (!isValidUuid(id)) {
    throw new AdminValidationError('ID bagian tidak valid');
  }
  const normalizedId = id.toLowerCase();

  try {
    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: departments.id,
          name: departments.name,
          picName: departments.picName,
        })
        .from(departments)
        .where(eq(departments.id, normalizedId))
        .limit(1);

      if (!existing) {
        throw new AdminNotFoundError('Bagian tidak ditemukan');
      }

      const [[referencedUser], [referencedDisposition]] = await Promise.all([
        tx
          .select({ id: users.id })
          .from(users)
          .where(eq(users.departmentId, normalizedId))
          .limit(1),
        tx
          .select({ id: dispositionRecipients.id })
          .from(dispositionRecipients)
          .where(eq(dispositionRecipients.departmentId, normalizedId))
          .limit(1),
      ]);

      if (referencedUser || referencedDisposition) {
        throw new AdminConflictError(DEPARTMENT_IN_USE_MESSAGE);
      }

      const [deleted] = await tx
        .delete(departments)
        .where(eq(departments.id, normalizedId))
        .returning({ id: departments.id });

      if (!deleted) {
        throw new AdminNotFoundError('Bagian tidak ditemukan');
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'DEPARTMENT_DELETED',
          entityType: 'department',
          entityId: normalizedId,
          metadata: {
            name: existing.name,
            picName: existing.picName,
          },
        },
        tx
      );
    });
  } catch (error) {
    if (hasPgErrorCode(error, '23503')) {
      throw new AdminConflictError(DEPARTMENT_IN_USE_MESSAGE);
    }
    throw error;
  }
}

/**
 * Lists all users with department info while omitting `passwordHash`.
 */
export async function listUsers(): Promise<UserItem[]> {
  const rows = await db
    .select({
      ...SAFE_USER_COLUMNS,
      departmentName: departments.name,
    })
    .from(users)
    .leftJoin(departments, eq(users.departmentId, departments.id))
    .orderBy(asc(users.fullName));

  return rows.map((row) => toUserItem(row, row.departmentName ?? null));
}

/**
 * Creates a user account with normalized email, bcrypt password hashing (cost 10),
 * `BAGIAN` department validation, and `USER_CREATED` audit logging.
 */
export async function createUser(
  input: CreateUserInput,
  actorUserId: string
): Promise<UserItem> {
  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminValidationError(
      parsed.error.issues[0]?.message ?? 'Data pengguna tidak valid'
    );
  }
  const data = parsed.data;
  const targetDepartmentId =
    data.role === 'BAGIAN' ? (data.departmentId ?? null) : null;

  try {
    return await db.transaction(async (tx) => {
      await assertUniqueUserEmail(tx, data.email);
      const departmentName = await resolveVerifiedDepartmentName(
        tx,
        data.role,
        targetDepartmentId
      );

      const passwordHash = await bcrypt.hash(data.password, BCRYPT_COST);

      const [created] = await tx
        .insert(users)
        .values({
          fullName: data.fullName,
          email: data.email,
          passwordHash,
          jobTitle: data.jobTitle,
          role: data.role,
          departmentId: targetDepartmentId,
          isActive: data.isActive,
        })
        .returning(SAFE_USER_COLUMNS);

      if (!created) {
        throw new Error('Gagal menyimpan data pengguna');
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'USER_CREATED',
          entityType: 'user',
          entityId: created.id,
          metadata: {
            email: created.email,
            role: created.role,
            departmentId: created.departmentId,
            isActive: created.isActive,
          },
        },
        tx
      );

      return toUserItem(created, departmentName);
    });
  } catch (error) {
    if (hasPgErrorCode(error, '23505')) {
      throw new AdminConflictError('Email sudah terdaftar');
    }
    throw error;
  }
}

/**
 * Updates a user inside a transaction, enforcing the last-active-admin guard
 * and revoking active sessions when deactivated or password-reset.
 */
export async function updateUser(
  id: string,
  input: UpdateUserInput,
  actorUserId: string
): Promise<UserItem> {
  if (!isValidUuid(id)) {
    throw new AdminValidationError('ID pengguna tidak valid');
  }
  const normalizedId = id.toLowerCase();

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) {
    throw new AdminValidationError(
      parsed.error.issues[0]?.message ?? 'Data pembaruan pengguna tidak valid'
    );
  }
  const data = parsed.data;

  try {
    return await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
          jobTitle: users.jobTitle,
          role: users.role,
          departmentId: users.departmentId,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, normalizedId))
        .limit(1);

      if (!existing) {
        throw new AdminNotFoundError('Pengguna tidak ditemukan');
      }

      const nextRole = data.role ?? existing.role;
      const nextIsActive = data.isActive ?? existing.isActive;
      const targetWasActiveAdmin =
        existing.role === 'ADMIN' && existing.isActive;

      if (targetWasActiveAdmin && (nextRole !== 'ADMIN' || !nextIsActive)) {
        const activeAdmins = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)))
          .for('update');

        assertNotRemovingLastAdmin({
          targetWasActiveAdmin: true,
          remainingActiveAdmins: activeAdmins.length,
          nextRole,
          nextIsActive,
        });
      }

      if (data.email !== undefined && data.email !== existing.email) {
        await assertUniqueUserEmail(tx, data.email, normalizedId);
      }

      const nextDepartmentId =
        nextRole !== 'BAGIAN'
          ? null
          : data.departmentId !== undefined
            ? data.departmentId
            : existing.departmentId;

      const departmentName = await resolveVerifiedDepartmentName(
        tx,
        nextRole,
        nextDepartmentId
      );

      const isPasswordReset = typeof data.password === 'string';
      const passwordHash = isPasswordReset
        ? await bcrypt.hash(data.password!, BCRYPT_COST)
        : undefined;

      const [updated] = await tx
        .update(users)
        .set({
          fullName: data.fullName ?? existing.fullName,
          email: data.email ?? existing.email,
          jobTitle: data.jobTitle ?? existing.jobTitle,
          role: nextRole,
          departmentId: nextDepartmentId,
          isActive: nextIsActive,
          ...(passwordHash ? { passwordHash } : {}),
          updatedAt: new Date(),
        })
        .where(eq(users.id, normalizedId))
        .returning(SAFE_USER_COLUMNS);

      if (!updated) {
        throw new AdminNotFoundError('Pengguna tidak ditemukan');
      }

      const shouldRevokeSessions =
        (existing.isActive && !nextIsActive) ||
        data.isActive === false ||
        isPasswordReset;

      if (shouldRevokeSessions) {
        await tx.delete(sessions).where(eq(sessions.userId, normalizedId));
      }

      await recordAuditLog(
        {
          actorUserId,
          action: 'USER_UPDATED',
          entityType: 'user',
          entityId: normalizedId,
          metadata: {
            email: updated.email,
            role: updated.role,
            departmentId: updated.departmentId,
            isActive: updated.isActive,
            passwordReset: isPasswordReset,
            sessionsRevoked: shouldRevokeSessions,
          },
        },
        tx
      );

      return toUserItem(updated, departmentName);
    });
  } catch (error) {
    if (hasPgErrorCode(error, '23505')) {
      throw new AdminConflictError('Email sudah terdaftar');
    }
    throw error;
  }
}
