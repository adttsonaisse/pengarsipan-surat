import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { db, type Database } from '@/db';
import {
  notifications,
  users,
  type DispositionStatus,
  type NotificationType,
} from '@/db/schema';
import { isValidUuid } from '@/lib/upload/file-route-helpers';

export const DEFAULT_NOTIFICATION_LIMIT = 20;
export const MAX_NOTIFICATION_LIMIT = 50;

export type NotificationExecutor = Pick<Database, 'select' | 'insert'>;

export type NotificationItem = {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  referenceType: string;
  referenceId: string;
  isRead: boolean;
  createdAt: string;
};

/**
 * Error thrown when notification query or route parameters fail validation.
 */
export class NotificationValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotificationValidationError';
  }
}

/**
 * Error thrown when a notification is missing or does not belong to the requesting user.
 */
export class NotificationNotFoundError extends Error {
  constructor(message: string = 'Notifikasi tidak ditemukan') {
    super(message);
    this.name = 'NotificationNotFoundError';
  }
}

/**
 * Maps notification domain errors to HTTP status codes and safe messages.
 */
export function getNotificationErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof NotificationValidationError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof NotificationNotFoundError) {
    return { status: 404, message: error.message };
  }
  return null;
}

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function mapNotificationRow(row: {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  referenceType: string;
  referenceId: string;
  isRead: boolean;
  createdAt: Date | string;
}): NotificationItem {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    isRead: row.isRead,
    createdAt: toIsoString(row.createdAt),
  };
}

function formatDispositionStatusLabel(status: DispositionStatus): string {
  switch (status) {
    case 'BELUM_DIBACA':
      return 'Belum dibaca';
    case 'DIPROSES':
      return 'Diproses';
    case 'SELESAI':
      return 'Selesai';
  }
}

/**
 * Emits `DISPOSITION_NEW` notifications to all active users whose `departmentId` is in target departments.
 */
export async function notifyDispositionNew(
  input: {
    recipientEntries: Array<{ recipientId: string; departmentId: string }>;
    letterNumber: string;
    letterTitle: string;
    senderName: string;
    instruction: string;
  },
  executor: NotificationExecutor = db
): Promise<void> {
  if (input.recipientEntries.length === 0) {
    return;
  }

  const recipientIdByDept = new Map<string, string>();
  for (const entry of input.recipientEntries) {
    recipientIdByDept.set(entry.departmentId, entry.recipientId);
  }
  const departmentIds = Array.from(recipientIdByDept.keys());

  const targetUsers = await executor
    .select({
      id: users.id,
      departmentId: users.departmentId,
    })
    .from(users)
    .where(
      and(eq(users.isActive, true), inArray(users.departmentId, departmentIds))
    );

  const values = targetUsers
    .map((targetUser) => {
      const recipientId = targetUser.departmentId
        ? recipientIdByDept.get(targetUser.departmentId)
        : undefined;
      if (!recipientId) {
        return null;
      }
      return {
        userId: targetUser.id,
        type: 'DISPOSITION_NEW' as const,
        title: `Disposisi baru: ${input.letterNumber}`,
        body: `${input.senderName} mendisposisikan "${input.letterTitle}": ${input.instruction}`,
        referenceType: 'disposition_recipient',
        referenceId: recipientId,
        isRead: false,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  if (values.length > 0) {
    await executor.insert(notifications).values(values);
  }
}

/**
 * Emits a `DISPOSITION_UPDATED` notification to the disposition sender.
 */
export async function notifyDispositionUpdated(
  input: {
    recipientId: string;
    senderUserId: string;
    actorName: string;
    departmentName: string;
    letterNumber: string;
    status: DispositionStatus;
  },
  executor: Pick<Database, 'insert'> = db
): Promise<void> {
  await executor.insert(notifications).values({
    userId: input.senderUserId,
    type: 'DISPOSITION_UPDATED',
    title: `Pembaruan disposisi: ${input.letterNumber}`,
    body: `${input.actorName} (${input.departmentName}) memperbarui status menjadi ${formatDispositionStatusLabel(input.status)}`,
    referenceType: 'disposition_recipient',
    referenceId: input.recipientId,
    isRead: false,
  });
}

/**
 * Inserts a `BACKUP_FAILED` notification for every active `ADMIN` user.
 */
export async function notifyAdminsBackupFailed(
  input: { backupJobId: string; errorMessage: string },
  executor: NotificationExecutor = db
): Promise<void> {
  const adminUsers = await executor
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)));

  if (adminUsers.length === 0) {
    return;
  }

  const message =
    input.errorMessage.trim() || 'Proses backup gagal dijalankan';

  await executor.insert(notifications).values(
    adminUsers.map((admin) => ({
      userId: admin.id,
      type: 'BACKUP_FAILED' as const,
      title: 'Backup database gagal',
      body: message,
      referenceType: 'backup_job',
      referenceId: input.backupJobId,
      isRead: false,
    }))
  );
}

/**
 * Parses query parameters for `GET /api/notifications`.
 */
export function parseNotificationListParams(searchParams: URLSearchParams): {
  limit: number;
  unreadOnly: boolean;
} {
  const rawLimit = searchParams.get('limit')?.trim();
  let limit = DEFAULT_NOTIFICATION_LIMIT;
  if (rawLimit) {
    const parsed = Number(rawLimit);
    if (
      !Number.isInteger(parsed) ||
      parsed < 1 ||
      parsed > MAX_NOTIFICATION_LIMIT
    ) {
      throw new NotificationValidationError(
        `Batas notifikasi harus bilangan bulat antara 1 dan ${MAX_NOTIFICATION_LIMIT}`
      );
    }
    limit = parsed;
  }

  const rawUnreadOnly = searchParams.get('unreadOnly')?.trim();
  if (
    rawUnreadOnly &&
    rawUnreadOnly !== 'true' &&
    rawUnreadOnly !== 'false'
  ) {
    throw new NotificationValidationError(
      'Parameter unreadOnly harus bernilai true atau false'
    );
  }

  return {
    limit,
    unreadOnly: rawUnreadOnly === 'true',
  };
}

/**
 * Lists recent notifications and unread count strictly scoped to `userId`.
 */
export async function listUserNotifications(
  userId: string,
  options: { limit?: number; unreadOnly?: boolean } = {}
): Promise<{ items: NotificationItem[]; unreadCount: number }> {
  const limit = Math.min(
    MAX_NOTIFICATION_LIMIT,
    Math.max(1, Math.trunc(options.limit ?? DEFAULT_NOTIFICATION_LIMIT))
  );
  const unreadFilter = and(
    eq(notifications.userId, userId),
    eq(notifications.isRead, false)
  );
  const listFilter = options.unreadOnly
    ? unreadFilter
    : eq(notifications.userId, userId);

  const [rows, countRows] = await Promise.all([
    db
      .select({
        id: notifications.id,
        type: notifications.type,
        title: notifications.title,
        body: notifications.body,
        referenceType: notifications.referenceType,
        referenceId: notifications.referenceId,
        isRead: notifications.isRead,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .where(listFilter)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit),
    db
      .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
      .from(notifications)
      .where(unreadFilter),
  ]);

  return {
    items: rows.map(mapNotificationRow),
    unreadCount: Number(countRows[0]?.count ?? 0),
  };
}

/**
 * Marks a single notification as read if owned by `userId`.
 */
export async function markNotificationRead(
  notificationId: string,
  userId: string
): Promise<NotificationItem> {
  if (!isValidUuid(notificationId)) {
    throw new NotificationValidationError('ID notifikasi tidak valid');
  }

  const [updated] = await db
    .update(notifications)
    .set({ isRead: true })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.userId, userId)
      )
    )
    .returning({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      referenceType: notifications.referenceType,
      referenceId: notifications.referenceId,
      isRead: notifications.isRead,
      createdAt: notifications.createdAt,
    });

  if (!updated) {
    throw new NotificationNotFoundError();
  }

  return mapNotificationRow(updated);
}

/**
 * Marks all unread notifications belonging to `userId` as read.
 */
export async function markAllNotificationsRead(
  userId: string
): Promise<{ updatedCount: number }> {
  const updatedRows = await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.userId, userId), eq(notifications.isRead, false)))
    .returning({ id: notifications.id });

  return { updatedCount: updatedRows.length };
}
