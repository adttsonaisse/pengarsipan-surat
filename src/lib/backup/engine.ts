import { execFile as execFileCallback } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '@/db';
import {
  backupJobs,
  fileAssets,
  type BackupStatus,
  type BackupTrigger,
} from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { notifyAdminsBackupFailed } from '@/lib/notifications/service';
import {
  getStorageProvider,
  StorageDisconnectedError,
  type StorageProvider,
} from '@/lib/storage';
import { isValidUuid } from '@/lib/upload/file-route-helpers';
import {
  executeRestoreSequence,
  RestoreRollbackFailedError,
  RestoreRolledBackError,
} from './restore-flow';

const execFile = promisify(execFileCallback);

/** pg_dump writes to a file via `-f`, so captured stdout/stderr stays small. */
const PG_TOOL_MAX_BUFFER_BYTES = 10 * 1024 * 1024;

export const DEFAULT_BACKUP_PAGE_SIZE = 10;
export const MAX_BACKUP_PAGE_SIZE = 100;
const PG_DUMP_TIMEOUT_MS = 120_000;
const PG_RESTORE_TIMEOUT_MS = 180_000;
export const DISCONNECTED_BACKUP_ERROR = 'Gagal, koneksi Drive terputus';

export type BackupDeps = {
  dumpDb?: (outPath: string) => Promise<void>;
  restoreDb?: (inPath: string) => Promise<void>;
  storage?: StorageProvider;
};

export type BackupJobRecord = {
  id: string;
  triggerType: BackupTrigger;
  status: BackupStatus;
  totalFiles: number;
  totalSizeBytes: number;
  storageKey: string | null;
  errorMessage: string | null;
  createdBy: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type BackupJobListResult = {
  latestBackup: BackupJobRecord | null;
  items: BackupJobRecord[];
  total: number;
  hasMore: boolean;
};

export type RunBackupJobInput = {
  triggerType: BackupTrigger;
  actorUserId?: string | null;
  deps?: BackupDeps;
  returnBuffer?: boolean;
  /** @internal Lock token passed by restoreFromBackup across the full restore sequence. */
  _lockToken?: symbol;
};

export const restoreConfirmSchema = z.object({
  confirm: z.literal(true, 'Konfirmasi restore wajib disetujui'),
});

/**
 * Error thrown when a backup or restore operation is already in progress.
 */
export class BackupInProgressError extends Error {
  constructor(
    message = 'Proses backup atau restore lain sedang berjalan'
  ) {
    super(message);
    this.name = 'BackupInProgressError';
  }
}

/**
 * Error thrown when a target backup job record cannot be found.
 */
export class BackupNotFoundError extends Error {
  constructor(message = 'Data backup tidak ditemukan') {
    super(message);
    this.name = 'BackupNotFoundError';
  }
}

/**
 * Error thrown when backup/restore input or target state fails validation.
 */
export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

/**
 * Maps backup domain errors to HTTP status codes and safe messages.
 */
export function getBackupErrorInfo(
  error: unknown
): { status: number; message: string } | null {
  if (error instanceof BackupValidationError) {
    return { status: 400, message: error.message };
  }
  if (error instanceof BackupNotFoundError) {
    return { status: 404, message: error.message };
  }
  if (error instanceof BackupInProgressError) {
    return { status: 409, message: error.message };
  }
  if (error instanceof StorageDisconnectedError) {
    return { status: 503, message: DISCONNECTED_BACKUP_ERROR };
  }
  return null;
}

/**
 * Maps a completed or failed BackupJobRecord to its API HTTP status and JSON body.
 */
export function resolveBackupRunHttpResult(backup: BackupJobRecord): {
  status: number;
  body: { backup: BackupJobRecord; error?: string };
} {
  if (backup.status === 'BERHASIL') {
    return { status: 201, body: { backup } };
  }
  const errorMessage =
    backup.errorMessage ?? 'Proses backup gagal dijalankan';
  const status = errorMessage === DISCONNECTED_BACKUP_ERROR ? 503 : 500;
  return {
    status,
    body: { error: errorMessage, backup },
  };
}

const globalForBackupLock = globalThis as unknown as {
  __earsipBackupLockToken?: symbol | null;
};

function isBackupLockActive(): boolean {
  return Boolean(globalForBackupLock.__earsipBackupLockToken);
}

function acquireBackupLock(): symbol {
  if (globalForBackupLock.__earsipBackupLockToken) {
    throw new BackupInProgressError();
  }
  const token = Symbol('earsip-backup-lock');
  globalForBackupLock.__earsipBackupLockToken = token;
  return token;
}

function releaseBackupLock(token: symbol): void {
  if (globalForBackupLock.__earsipBackupLockToken === token) {
    globalForBackupLock.__earsipBackupLockToken = null;
  }
}

const BACKUP_JOB_COLUMNS = {
  id: backupJobs.id,
  triggerType: backupJobs.triggerType,
  status: backupJobs.status,
  totalFiles: backupJobs.totalFiles,
  totalSizeBytes: backupJobs.totalSizeBytes,
  storageKey: backupJobs.storageKey,
  errorMessage: backupJobs.errorMessage,
  createdBy: backupJobs.createdBy,
  startedAt: backupJobs.startedAt,
  finishedAt: backupJobs.finishedAt,
};

type BackupJobRow = {
  id: string;
  triggerType: BackupTrigger;
  status: BackupStatus;
  totalFiles: number;
  totalSizeBytes: number;
  storageKey: string | null;
  errorMessage: string | null;
  createdBy: string | null;
  startedAt: Date | string;
  finishedAt: Date | string | null;
};

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function mapBackupJobRow(row: BackupJobRow): BackupJobRecord {
  return {
    id: row.id,
    triggerType: row.triggerType,
    status: row.status,
    totalFiles: Number(row.totalFiles ?? 0),
    totalSizeBytes: Number(row.totalSizeBytes ?? 0),
    storageKey: row.storageKey ?? null,
    errorMessage: row.errorMessage ?? null,
    createdBy: row.createdBy ?? null,
    startedAt: toIsoString(row.startedAt),
    finishedAt: row.finishedAt ? toIsoString(row.finishedAt) : null,
  };
}

async function reconcileBackupJobRecord(job: BackupJobRecord): Promise<void> {
  const values = {
    id: job.id,
    triggerType: job.triggerType,
    status: job.status,
    totalFiles: job.totalFiles,
    totalSizeBytes: job.totalSizeBytes,
    storageKey: job.storageKey,
    errorMessage: job.errorMessage,
    createdBy: job.createdBy,
    startedAt: new Date(job.startedAt),
    finishedAt: job.finishedAt ? new Date(job.finishedAt) : null,
  };
  const updateSet = {
    status: values.status,
    totalFiles: values.totalFiles,
    totalSizeBytes: values.totalSizeBytes,
    storageKey: values.storageKey,
    errorMessage: values.errorMessage,
    finishedAt: values.finishedAt,
  };

  try {
    await db
      .insert(backupJobs)
      .values(values)
      .onConflictDoUpdate({
        target: backupJobs.id,
        set: updateSet,
      });
  } catch (error) {
    const errObj = error as {
      code?: string;
      cause?: { code?: string };
    } | null;
    const pgCode = errObj?.code ?? errObj?.cause?.code;
    if (pgCode === '23503' && values.createdBy !== null) {
      try {
        await db
          .insert(backupJobs)
          .values({ ...values, createdBy: null })
          .onConflictDoUpdate({
            target: backupJobs.id,
            set: updateSet,
          });
      } catch {
        // Best-effort reconciliation so a DB error never masks restore or rollback outcome
      }
    }
  }
}

function formatBackupFilename(date: Date = new Date()): string {
  const timeZone = process.env.APP_TIMEZONE?.trim() || 'Asia/Jakarta';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes, fallback: string) =>
    parts.find((part) => part.type === type)?.value ?? fallback;

  return `earsip-backup-${get('year', '1970')}${get('month', '01')}${get('day', '01')}-${get('hour', '00')}${get('minute', '00')}${get('second', '00')}.dump`;
}

const POSTGRES_URI_CREDENTIALS_REGEX =
  /(postgres(?:ql)?:\/\/)([^:@\s/]+):([^@\s/]+)@/gi;

function sanitizeErrorText(text: string, databaseUrl?: string): string {
  let sanitized = text;
  if (databaseUrl) {
    sanitized = sanitized.split(databaseUrl).join('[DATABASE_URL]');
  }
  return sanitized.replace(POSTGRES_URI_CREDENTIALS_REGEX, '$1[REDACTED]@');
}

function sanitizePgToolError(
  error: unknown,
  databaseUrl: string,
  toolName: 'pg_dump' | 'pg_restore'
): Error {
  const err = error as {
    message?: string;
    stderr?: string | Buffer;
    code?: string | number;
  };
  const stderrText =
    typeof err?.stderr === 'string'
      ? err.stderr.trim()
      : Buffer.isBuffer(err?.stderr)
        ? err.stderr.toString('utf8').trim()
        : '';

  const rawMessage =
    stderrText ||
    (typeof err?.message === 'string' ? err.message.trim() : '') ||
    `${toolName} gagal dijalankan`;

  const cleanLines = sanitizeErrorText(rawMessage, databaseUrl)
    .split('\n')
    .filter((line) => !line.startsWith('Command failed:'))
    .join('\n')
    .trim();

  const finalMessage = cleanLines || `${toolName} gagal dijalankan`;
  const wrapped = new Error(finalMessage);
  if (err?.code !== undefined) {
    (wrapped as NodeJS.ErrnoException).code = String(err.code);
  }
  return wrapped;
}

function mapBackupErrorMessage(error: unknown): string {
  if (error instanceof StorageDisconnectedError) {
    return DISCONNECTED_BACKUP_ERROR;
  }
  if (error instanceof Error) {
    const trimmed = sanitizeErrorText(
      error.message,
      process.env.DATABASE_URL?.trim()
    ).trim();
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return 'Proses backup gagal dijalankan';
}

function resolveDatabaseUrl(): string {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL belum dikonfigurasi');
  }
  return databaseUrl;
}

/**
 * Runs `pg_dump` in custom format to `outPath` via `execFile` with zero shell interpolation.
 */
export async function dumpDb(outPath: string): Promise<void> {
  const databaseUrl = resolveDatabaseUrl();
  const binary = process.env.PG_DUMP_BINARY_PATH?.trim() || 'pg_dump';
  try {
    await execFile(
      binary,
      [
        '--format=custom',
        '--no-owner',
        '--no-acl',
        '-f',
        outPath,
        databaseUrl,
      ],
      { timeout: PG_DUMP_TIMEOUT_MS, maxBuffer: PG_TOOL_MAX_BUFFER_BYTES }
    );
  } catch (error) {
    throw sanitizePgToolError(error, databaseUrl, 'pg_dump');
  }
}

/**
 * Runs `pg_restore` cleanly inside a single transaction from `inPath` via `execFile` with zero shell interpolation.
 */
export async function restoreDb(inPath: string): Promise<void> {
  const databaseUrl = resolveDatabaseUrl();
  const binary = process.env.PG_RESTORE_BINARY_PATH?.trim() || 'pg_restore';
  try {
    await execFile(
      binary,
      [
        '--clean',
        '--if-exists',
        '--no-owner',
        '--no-acl',
        '--single-transaction',
        '-d',
        databaseUrl,
        inPath,
      ],
      { timeout: PG_RESTORE_TIMEOUT_MS, maxBuffer: PG_TOOL_MAX_BUFFER_BYTES }
    );
  } catch (error) {
    throw sanitizePgToolError(error, databaseUrl, 'pg_restore');
  }
}

/**
 * Parses and validates pagination query parameters for `GET /api/backups`.
 */
export function parseBackupListParams(searchParams: URLSearchParams): {
  limit: number;
  offset: number;
} {
  const rawOffset = searchParams.get('offset')?.trim();
  let offset = 0;
  if (rawOffset) {
    const parsedOffset = Number(rawOffset);
    if (!Number.isInteger(parsedOffset) || parsedOffset < 0) {
      throw new BackupValidationError('Offset harus bilangan bulat minimal 0');
    }
    offset = parsedOffset;
  }

  const rawLimit = searchParams.get('limit')?.trim();
  let limit = DEFAULT_BACKUP_PAGE_SIZE;
  if (rawLimit) {
    const parsedLimit = Number(rawLimit);
    if (
      !Number.isInteger(parsedLimit) ||
      parsedLimit < 1 ||
      parsedLimit > MAX_BACKUP_PAGE_SIZE
    ) {
      throw new BackupValidationError(
        `Batas data harus bilangan bulat antara 1 dan ${MAX_BACKUP_PAGE_SIZE}`
      );
    }
    limit = parsedLimit;
  }

  return { limit, offset };
}

/**
 * Lists backup history ordered newest-first alongside the latest backup entry.
 */
export async function listBackupJobs(
  options: { limit?: number; offset?: number } = {}
): Promise<BackupJobListResult> {
  const limit = Math.min(
    MAX_BACKUP_PAGE_SIZE,
    Math.max(1, Math.trunc(options.limit ?? DEFAULT_BACKUP_PAGE_SIZE))
  );
  const offset = Math.max(0, Math.trunc(options.offset ?? 0));

  const [rows, totalRows, latestRows] = await Promise.all([
    db
      .select(BACKUP_JOB_COLUMNS)
      .from(backupJobs)
      .orderBy(desc(backupJobs.startedAt), desc(backupJobs.id))
      .limit(limit)
      .offset(offset),
    db.select({ count: sql<number>`count(*)::int` }).from(backupJobs),
    offset > 0
      ? db
          .select(BACKUP_JOB_COLUMNS)
          .from(backupJobs)
          .orderBy(desc(backupJobs.startedAt), desc(backupJobs.id))
          .limit(1)
      : Promise.resolve(null),
  ]);

  const items = rows.map(mapBackupJobRow);
  const total = Number(totalRows[0]?.count ?? 0);
  const latestBackup =
    offset === 0
      ? (items[0] ?? null)
      : latestRows && latestRows[0]
        ? mapBackupJobRow(latestRows[0])
        : null;

  return {
    latestBackup,
    items,
    total,
    hasMore: offset + items.length < total,
  };
}

/**
 * Executes a database backup job, uploads the custom dump archive to storage, and updates job history + notifications.
 */
export async function runBackupJob(
  input: Omit<RunBackupJobInput, 'returnBuffer'> & { returnBuffer: true }
): Promise<BackupJobRecord & { buffer: Buffer }>;
export async function runBackupJob(
  input: RunBackupJobInput
): Promise<BackupJobRecord>;
export async function runBackupJob(
  input: RunBackupJobInput
): Promise<BackupJobRecord | (BackupJobRecord & { buffer: Buffer })> {
  const callerOwnsLock = Boolean(
    input._lockToken &&
      input._lockToken === globalForBackupLock.__earsipBackupLockToken
  );
  const acquiredToken = callerOwnsLock ? null : acquireBackupLock();

  try {
    const startedAt = new Date();
    const [createdJob] = await db
      .insert(backupJobs)
      .values({
        triggerType: input.triggerType,
        status: 'BERJALAN',
        totalFiles: 0,
        totalSizeBytes: 0,
        createdBy: input.actorUserId ?? null,
        startedAt,
      })
      .returning(BACKUP_JOB_COLUMNS);

    if (!createdJob) {
      throw new Error('Gagal membuat catatan proses backup');
    }

    let totalFiles = 0;
    try {
      const countRows = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(fileAssets)
        .where(eq(fileAssets.status, 'ATTACHED'));
      totalFiles = Number(countRows[0]?.count ?? 0);

      const storage = input.deps?.storage ?? getStorageProvider();
      const dumpDbFn = input.deps?.dumpDb ?? dumpDb;
      const filename = formatBackupFilename(startedAt);

      const tempDir = await mkdtemp(path.join(tmpdir(), 'earsip-backup-'));
      const outPath = path.join(tempDir, filename);
      let buffer: Buffer;
      try {
        await dumpDbFn(outPath);
        buffer = await readFile(outPath);
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }

      const uploadResult = await storage.upload({
        buffer,
        filename,
        mimeType: 'application/octet-stream',
        subfolder: 'backups',
      });

      const finishedAt = new Date();
      const [completedJob] = await db
        .update(backupJobs)
        .set({
          status: 'BERHASIL',
          totalFiles,
          totalSizeBytes: buffer.byteLength,
          storageKey: uploadResult.storageKey,
          errorMessage: null,
          finishedAt,
        })
        .where(eq(backupJobs.id, createdJob.id))
        .returning(BACKUP_JOB_COLUMNS);

      const record = mapBackupJobRow(
        completedJob ?? {
          ...createdJob,
          status: 'BERHASIL',
          totalFiles,
          totalSizeBytes: buffer.byteLength,
          storageKey: uploadResult.storageKey,
          errorMessage: null,
          finishedAt,
        }
      );

      try {
        await recordAuditLog({
          actorUserId: input.actorUserId ?? null,
          action: 'BACKUP_COMPLETED',
          entityType: 'backup_job',
          entityId: createdJob.id,
          metadata: {
            triggerType: input.triggerType,
            totalFiles,
            totalSizeBytes: buffer.byteLength,
            storageKey: uploadResult.storageKey,
          },
        });
      } catch {
        // Best-effort audit logging so completed backup is never reverted to GAGAL
      }

      if (input.returnBuffer) {
        return { ...record, buffer };
      }
      return record;
    } catch (error) {
      const errorMessage = mapBackupErrorMessage(error);
      const finishedAt = new Date();

      const [failedJob] = await db
        .update(backupJobs)
        .set({
          status: 'GAGAL',
          totalFiles,
          totalSizeBytes: 0,
          errorMessage,
          finishedAt,
        })
        .where(eq(backupJobs.id, createdJob.id))
        .returning(BACKUP_JOB_COLUMNS);

      try {
        await notifyAdminsBackupFailed({
          backupJobId: createdJob.id,
          errorMessage,
        });
      } catch {
        // Best-effort notification so failed job state is never masked
      }

      try {
        await recordAuditLog({
          actorUserId: input.actorUserId ?? null,
          action: 'BACKUP_FAILED',
          entityType: 'backup_job',
          entityId: createdJob.id,
          metadata: {
            triggerType: input.triggerType,
            errorMessage,
          },
        });
      } catch {
        // Best-effort audit logging on backup failure
      }

      if (input.triggerType === 'PRE_RESTORE') {
        throw error;
      }

      return mapBackupJobRow(
        failedJob ?? {
          ...createdJob,
          status: 'GAGAL',
          totalFiles,
          totalSizeBytes: 0,
          errorMessage,
          finishedAt,
        }
      );
    }
  } finally {
    if (acquiredToken) {
      releaseBackupLock(acquiredToken);
    }
  }
}

/**
 * Validates a failed backup job and triggers a new manual backup run.
 */
export async function retryBackupJob(input: {
  failedJobId: string;
  actorUserId: string;
  deps?: BackupDeps;
}): Promise<BackupJobRecord> {
  if (!isValidUuid(input.failedJobId)) {
    throw new BackupValidationError('ID backup tidak valid');
  }

  if (isBackupLockActive()) {
    throw new BackupInProgressError();
  }

  const normalizedId = input.failedJobId.toLowerCase();
  const [existing] = await db
    .select(BACKUP_JOB_COLUMNS)
    .from(backupJobs)
    .where(eq(backupJobs.id, normalizedId))
    .limit(1);

  if (!existing) {
    throw new BackupNotFoundError('Data backup tidak ditemukan');
  }

  if (existing.status !== 'GAGAL') {
    throw new BackupValidationError(
      'Hanya backup berstatus gagal yang dapat diulang'
    );
  }

  return runBackupJob({
    triggerType: 'MANUAL',
    actorUserId: input.actorUserId,
    deps: input.deps,
  });
}

/**
 * Restores the database from a completed backup after creating a PRE_RESTORE snapshot,
 * rolling back automatically if the target restore fails.
 */
export async function restoreFromBackup(input: {
  backupJobId: string;
  actorUserId: string;
  deps?: BackupDeps;
}): Promise<{ restoredFromId: string; preRestoreBackupId: string }> {
  if (!isValidUuid(input.backupJobId)) {
    throw new BackupValidationError('ID backup tidak valid');
  }

  const lockToken = acquireBackupLock();

  try {
    const normalizedId = input.backupJobId.toLowerCase();
    const [targetJob] = await db
      .select(BACKUP_JOB_COLUMNS)
      .from(backupJobs)
      .where(eq(backupJobs.id, normalizedId))
      .limit(1);

    if (!targetJob) {
      throw new BackupNotFoundError('Data backup tidak ditemukan');
    }

    if (targetJob.status !== 'BERHASIL' || !targetJob.storageKey) {
      throw new BackupValidationError(
        'Hanya backup berstatus berhasil yang dapat di-restore'
      );
    }

    const storage = input.deps?.storage ?? getStorageProvider();
    const restoreDbFn = input.deps?.restoreDb ?? restoreDb;
    const targetRecord = mapBackupJobRow(targetJob);
    let preSnapshotJob: BackupJobRecord | null = null;

    try {
      const sequenceResult = await executeRestoreSequence({
        createPreRestoreSnapshot: async () => {
          const preSnapshot = await runBackupJob({
            triggerType: 'PRE_RESTORE',
            actorUserId: input.actorUserId,
            deps: { ...input.deps, storage },
            returnBuffer: true,
            _lockToken: lockToken,
          });
          preSnapshotJob = preSnapshot;
          return {
            id: preSnapshot.id,
            buffer: preSnapshot.buffer,
          };
        },
        downloadTargetBackup: async () => {
          const downloaded = await storage.download(targetJob.storageKey!);
          return downloaded.buffer;
        },
        applyDump: async (dumpBuffer: Buffer) => {
          const tempDir = await mkdtemp(
            path.join(tmpdir(), 'earsip-restore-')
          );
          const inPath = path.join(tempDir, 'restore.dump');
          try {
            await writeFile(inPath, dumpBuffer);
            await restoreDbFn(inPath);
          } finally {
            await rm(tempDir, { recursive: true, force: true });
          }
        },
      });

      await reconcileBackupJobRecord(targetRecord);
      if (preSnapshotJob) {
        await reconcileBackupJobRecord(preSnapshotJob);
      }

      try {
        await recordAuditLog({
          actorUserId: input.actorUserId,
          action: 'BACKUP_RESTORED',
          entityType: 'backup_job',
          entityId: targetJob.id,
          metadata: {
            restoredFromId: targetJob.id,
            preRestoreBackupId: sequenceResult.preRestoreBackupId,
          },
        });
      } catch {
        // Best-effort post-restore audit log
      }

      return {
        restoredFromId: targetJob.id,
        preRestoreBackupId: sequenceResult.preRestoreBackupId,
      };
    } catch (error) {
      if (error instanceof RestoreRolledBackError) {
        if (preSnapshotJob) {
          await reconcileBackupJobRecord(preSnapshotJob);
        }
        try {
          await recordAuditLog({
            actorUserId: input.actorUserId,
            action: 'BACKUP_RESTORE_ROLLED_BACK',
            entityType: 'backup_job',
            entityId: targetJob.id,
            metadata: {
              restoredFromId: targetJob.id,
              preRestoreBackupId: error.preRestoreBackupId,
              errorMessage: error.message,
            },
          });
        } catch {
          // Best-effort post-rollback audit log
        }
      } else if (error instanceof RestoreRollbackFailedError) {
        try {
          await recordAuditLog({
            actorUserId: input.actorUserId,
            action: 'BACKUP_RESTORE_FAILED',
            entityType: 'backup_job',
            entityId: targetJob.id,
            metadata: {
              restoredFromId: targetJob.id,
              preRestoreBackupId: error.preRestoreBackupId,
              errorMessage: error.message,
            },
          });
        } catch {
          // Best-effort post-failure audit log
        }
      }
      throw error;
    }
  } finally {
    releaseBackupLock(lockToken);
  }
}
