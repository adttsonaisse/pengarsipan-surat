import { gunzipSync, gzipSync } from 'node:zlib';
import { NextRequest } from 'next/server';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import type { SessionUser } from '@/lib/auth/session';
import {
  StorageDisconnectedError,
  type StorageProvider,
} from '@/lib/storage/types';
import { backupJobs, departments, jobLocks, users } from '@/db/schema';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockNotifyAdminsBackupFailed = vi.fn();
const mockGetStorageProvider = vi.fn();
const dbHolder = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock('@/lib/audit', () => ({
  recordAuditLog: (...args: unknown[]) => mockRecordAuditLog(...args),
}));

vi.mock('@/lib/notifications/service', () => ({
  notifyAdminsBackupFailed: (...args: unknown[]) =>
    mockNotifyAdminsBackupFailed(...args),
}));

vi.mock('@/lib/storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/storage/types')>(
    '@/lib/storage/types'
  );
  return {
    StorageDisconnectedError: actual.StorageDisconnectedError,
    getStorageProvider: (...args: unknown[]) => mockGetStorageProvider(...args),
  };
});

// Routes and engine default to the app `db`; point it at the per-test temp database.
vi.mock('@/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db')>()),
  db: new Proxy(
    {},
    {
      get: (_t, prop) => {
        const current = dbHolder.current as Record<string | symbol, unknown>;
        const value = current[prop];
        return typeof value === 'function' ? value.bind(current) : value;
      },
    }
  ),
}));

import {
  executeRestoreSequence,
  RestoreRolledBackError,
} from '@/lib/backup/restore-flow';
import {
  BackupInProgressError,
  BackupNotFoundError,
  BackupValidationError,
  listBackupJobs,
  restoreFromBackup,
  retryBackupJob,
  runBackupJob,
} from '@/lib/backup/engine';
import { acquireJobLock } from '@/lib/db/locks';
import { GET as getBackupsRoute } from '@/app/api/backups/route';
import { POST as runBackupRoute } from '@/app/api/backups/run/route';
import { POST as retryBackupRoute } from '@/app/api/backups/[id]/retry/route';
import { POST as restoreBackupRoute } from '@/app/api/backups/[id]/restore/route';
import { createTestDb } from '../support/test-db';

const ADMIN_USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Administrator Sistem',
  email: 'admin@instansi.go.id',
  jobTitle: 'Administrator Sistem',
  role: 'ADMIN',
  departmentId: null,
};
const STAF_TU_USER: SessionUser = {
  ...ADMIN_USER,
  id: '22222222-2222-4222-8222-222222222222',
  role: 'STAF_TU',
};
const PIMPINAN_USER: SessionUser = {
  ...ADMIN_USER,
  id: '33333333-3333-4333-8333-333333333333',
  role: 'PIMPINAN',
};
const BAGIAN_USER: SessionUser = {
  ...ADMIN_USER,
  id: '44444444-4444-4444-8444-444444444444',
  role: 'BAGIAN',
};

const MISSING_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let stored: Map<string, Buffer>;

function unauthorizedResponse() {
  return new Response(
    JSON.stringify({ error: 'Sesi tidak valid atau telah berakhir' }),
    { status: 401 }
  );
}

function forbiddenResponse() {
  return new Response(
    JSON.stringify({ error: 'Anda tidak memiliki akses ke fitur ini' }),
    { status: 403 }
  );
}

function makeJsonRequest(url: string, body?: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

/** In-memory storage that really keeps uploaded snapshots so restore can download them. */
function createMemoryStorage(
  overrides: Partial<StorageProvider> = {}
): StorageProvider {
  return {
    driver: 'LOCAL',
    upload: vi.fn(async ({ buffer, filename }) => {
      const storageKey = `backups/${stored.size}-${filename}`;
      stored.set(storageKey, buffer);
      return { storageKey, storagePath: `/e-Arsip/${storageKey}` };
    }),
    download: vi.fn(async (key: string) => {
      const buffer = stored.get(key);
      if (!buffer) throw new Error('not found');
      return { buffer, mimeType: 'application/gzip' };
    }),
    delete: vi.fn(async () => undefined),
    getQuota: vi.fn(),
    ...overrides,
  } as unknown as StorageProvider;
}

async function seedAdmin() {
  await ctx.db.insert(users).values({
    id: ADMIN_USER.id,
    fullName: ADMIN_USER.fullName,
    email: ADMIN_USER.email,
    passwordHash: 'hash',
    jobTitle: 'Admin',
    role: 'ADMIN',
  });
}

async function seedDepartment(name: string) {
  await ctx.db.insert(departments).values({ name, picName: 'PIC' });
}

async function lockRows() {
  return ctx.db.select().from(jobLocks);
}

beforeEach(async () => {
  vi.clearAllMocks();
  stored = new Map();
  ctx = await createTestDb();
  dbHolder.current = ctx.db;
  mockRecordAuditLog.mockResolvedValue(undefined);
  mockNotifyAdminsBackupFailed.mockResolvedValue(undefined);
});

afterEach(async () => {
  await ctx.cleanup();
});

describe('Backup & Restore Engine', () => {
  describe('executeRestoreSequence', () => {
    it('creates a PRE_RESTORE snapshot before restoring target dump', async () => {
      const order: string[] = [];
      const result = await executeRestoreSequence({
        createPreRestoreSnapshot: async () => {
          order.push('pre-restore');
          return { id: 'pre-1', buffer: Buffer.from('pre-snapshot') };
        },
        downloadTargetBackup: async () => {
          order.push('download-target');
          return Buffer.from('target-snapshot');
        },
        applySnapshot: async () => {
          order.push('apply-target');
        },
      });
      expect(order).toEqual(['pre-restore', 'download-target', 'apply-target']);
      expect(result.preRestoreBackupId).toBe('pre-1');
    });

    it('throws RestoreRolledBackError on apply failure without re-applying the pre-restore snapshot', async () => {
      const applySnapshot = vi
        .fn()
        .mockRejectedValueOnce(new Error('restore exited 1'));

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({
            id: 'pre-1',
            buffer: Buffer.from('safe-snapshot'),
          }),
          downloadTargetBackup: async () => Buffer.from('corrupt-target'),
          applySnapshot,
        })
      ).rejects.toMatchObject({
        name: 'RestoreRolledBackError',
        preRestoreBackupId: 'pre-1',
        message:
          'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
      });

      expect(applySnapshot).toHaveBeenCalledTimes(1);
    });

    it('rethrows BackupValidationError from the target snapshot as-is', async () => {
      const applySnapshot = vi
        .fn()
        .mockRejectedValueOnce(new BackupValidationError('Format file backup tidak valid'));

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({ id: 'pre-1', buffer: Buffer.alloc(0) }),
          downloadTargetBackup: async () => Buffer.from('x'),
          applySnapshot,
        })
      ).rejects.toBeInstanceOf(BackupValidationError);
      expect(applySnapshot).toHaveBeenCalledTimes(1);
    });

    it('does not call applySnapshot when pre-restore snapshot or target download fails', async () => {
      const applySnapshot = vi.fn();
      const downloadTargetBackup = vi.fn();

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => {
            throw new Error('snapshot failed');
          },
          downloadTargetBackup,
          applySnapshot,
        })
      ).rejects.toThrow('snapshot failed');

      expect(downloadTargetBackup).not.toHaveBeenCalled();
      expect(applySnapshot).not.toHaveBeenCalled();

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({
            id: 'pre-1',
            buffer: Buffer.from('safe'),
          }),
          downloadTargetBackup: async () => {
            throw new StorageDisconnectedError();
          },
          applySnapshot,
        })
      ).rejects.toThrow(StorageDisconnectedError);

      expect(applySnapshot).not.toHaveBeenCalled();
    });
  });

  describe('runBackupJob', () => {
    it('runs a backup, uploads a gzip snapshot to the backups subfolder, and logs BACKUP_COMPLETED', async () => {
      await seedAdmin();
      const storage = createMemoryStorage();

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });

      expect(result.status).toBe('BERHASIL');
      const upload = (storage.upload as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(upload.mimeType).toBe('application/gzip');
      expect(upload.subfolder).toBe('backups');
      expect(upload.filename).toMatch(/^earsip-backup-\d{8}-\d{6}\.json\.gz$/);
      expect(result.storageKey).toBe(`backups/0-${upload.filename}`);
      expect(result.totalSizeBytes).toBe(upload.buffer.byteLength);
      expect(JSON.parse(gunzipSync(upload.buffer).toString()).format).toBe(
        'earsip-snapshot'
      );

      const [row] = await ctx.db.select().from(backupJobs);
      expect(row.status).toBe('BERHASIL');
      expect(row.createdBy).toBe(ADMIN_USER.id);
      expect(mockNotifyAdminsBackupFailed).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BACKUP_COMPLETED',
          entityId: result.id,
        })
      );
      expect(await lockRows()).toEqual([]);
    });

    it('formats the filename in Jakarta time', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-17T17:30:05Z'));
      try {
        const storage = createMemoryStorage();
        await runBackupJob({ triggerType: 'MANUAL', deps: { storage } });
        const upload = (storage.upload as ReturnType<typeof vi.fn>).mock.calls[0][0];
        expect(upload.filename).toBe('earsip-backup-20261218-003005.json.gz');
      } finally {
        vi.useRealTimers();
      }
    });

    it('marks job GAGAL with the Drive message and notifies admins on StorageDisconnectedError', async () => {
      const storage = createMemoryStorage({
        upload: vi.fn().mockRejectedValue(new StorageDisconnectedError()),
      });

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: null,
        deps: { storage },
      });

      expect(result.status).toBe('GAGAL');
      expect(result.errorMessage).toBe('Gagal, koneksi Drive terputus');
      expect(mockNotifyAdminsBackupFailed).toHaveBeenCalledWith({
        backupJobId: result.id,
        errorMessage: 'Gagal, koneksi Drive terputus',
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'BACKUP_FAILED' })
      );
      expect(await lockRows()).toEqual([]);
    });

    it('redacts DATABASE_URL and auth token from persisted error messages', async () => {
      process.env.DATABASE_URL = 'libsql://secret-db.turso.io';
      process.env.DATABASE_AUTH_TOKEN = 'tok-123';
      try {
        const storage = createMemoryStorage({
          upload: vi
            .fn()
            .mockRejectedValue(
              new Error('fail libsql://secret-db.turso.io with tok-123')
            ),
        });
        const result = await runBackupJob({
          triggerType: 'MANUAL',
          deps: { storage },
        });
        expect(result.errorMessage).toBe('fail [REDACTED] with [REDACTED]');
      } finally {
        delete process.env.DATABASE_URL;
        delete process.env.DATABASE_AUTH_TOKEN;
      }
    });

    it('persists GAGAL even if the failure notification throws', async () => {
      mockNotifyAdminsBackupFailed.mockRejectedValue(new Error('notify down'));
      const storage = createMemoryStorage({
        upload: vi.fn().mockRejectedValue(new Error('upload failed')),
      });
      const result = await runBackupJob({
        triggerType: 'MANUAL',
        deps: { storage },
      });
      expect(result.status).toBe('GAGAL');
      const [row] = await ctx.db.select().from(backupJobs);
      expect(row.status).toBe('GAGAL');
      expect(row.errorMessage).toBe('upload failed');
    });

    it('keeps the backup BERHASIL when the BACKUP_COMPLETED audit log throws', async () => {
      mockRecordAuditLog.mockRejectedValue(new Error('audit down'));
      const result = await runBackupJob({
        triggerType: 'MANUAL',
        deps: { storage: createMemoryStorage() },
      });
      expect(result.status).toBe('BERHASIL');
      expect(mockNotifyAdminsBackupFailed).not.toHaveBeenCalled();
    });

    it('rejects with BackupInProgressError when another holder owns the lock, and leaves their lock alone', async () => {
      const foreign = await acquireJobLock(ctx.db, 'backup');
      await expect(
        runBackupJob({
          triggerType: 'MANUAL',
          deps: { storage: createMemoryStorage() },
        })
      ).rejects.toBeInstanceOf(BackupInProgressError);
      expect((await lockRows())[0].token).toBe(foreign);
      expect(await ctx.db.select().from(backupJobs)).toEqual([]);
    });

    it('takes over an expired lock left by a crashed holder', async () => {
      await acquireJobLock(ctx.db, 'backup', -1000);
      const result = await runBackupJob({
        triggerType: 'MANUAL',
        deps: { storage: createMemoryStorage() },
      });
      expect(result.status).toBe('BERHASIL');
    });
  });

  describe('restoreFromBackup and retryBackupJob', () => {
    async function backupNow(storage: StorageProvider) {
      return runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });
    }

    it('creates a PRE_RESTORE snapshot, restores the data, keeps both backup_jobs rows, and logs BACKUP_RESTORED', async () => {
      await seedAdmin();
      await seedDepartment('Kepegawaian');
      const storage = createMemoryStorage();
      const target = await backupNow(storage);
      await seedDepartment('Keuangan');

      const result = await restoreFromBackup({
        backupJobId: target.id,
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });

      expect(result.restoredFromId).toBe(target.id);
      const depts = await ctx.db.select().from(departments);
      expect(depts.map((d) => d.name)).toEqual(['Kepegawaian']);

      const jobs = await ctx.db.select().from(backupJobs);
      const targetRow = jobs.find((j) => j.id === target.id)!;
      const preRow = jobs.find((j) => j.id === result.preRestoreBackupId)!;
      expect(targetRow.status).toBe('BERHASIL');
      expect(preRow.triggerType).toBe('PRE_RESTORE');
      expect(preRow.status).toBe('BERHASIL');
      expect(preRow.storageKey).toBeTruthy();
      expect(preRow.finishedAt).toBeInstanceOf(Date);
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BACKUP_RESTORED',
          entityId: target.id,
          metadata: {
            restoredFromId: target.id,
            preRestoreBackupId: result.preRestoreBackupId,
          },
        })
      );
      expect(await lockRows()).toEqual([]);
    });

    it('keeps its own lock across the PRE_RESTORE backup (no re-acquire, no BackupInProgressError)', async () => {
      await seedAdmin();
      const storage = createMemoryStorage();
      const target = await backupNow(storage);
      const seen: unknown[] = [];
      (storage.upload as ReturnType<typeof vi.fn>).mockImplementation(
        async ({ buffer, filename }: { buffer: Buffer; filename: string }) => {
          seen.push(await lockRows());
          const storageKey = `backups/${stored.size}-${filename}`;
          stored.set(storageKey, buffer);
          return { storageKey, storagePath: '/x' };
        }
      );

      await restoreFromBackup({
        backupJobId: target.id,
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });
      expect(seen).toHaveLength(1);
      expect((seen[0] as unknown[]).length).toBe(1);
    });

    // A target that passes validation but fails inside the DB transaction (duplicate primary key).
    async function brokenTarget(storage: StorageProvider) {
      const target = await backupNow(storage);
      const parsed = JSON.parse(
        gunzipSync(stored.get(target.storageKey!)!).toString('utf8')
      );
      parsed.tables.departments.push({ ...parsed.tables.departments[0] });
      stored.set(
        target.storageKey!,
        gzipSync(Buffer.from(JSON.stringify(parsed), 'utf8'))
      );
      return target;
    }

    it('leaves the database untouched on apply failure (no re-apply of PRE_RESTORE), keeps writes made after the PRE_RESTORE snapshot, and logs BACKUP_RESTORE_ROLLED_BACK', async () => {
      await seedAdmin();
      await seedDepartment('Kepegawaian');
      const storage = createMemoryStorage();
      const target = await brokenTarget(storage);
      await seedDepartment('Keuangan');
      // A concurrent writer commits after the PRE_RESTORE snapshot was taken.
      const baseUpload = storage.upload as ReturnType<typeof vi.fn>;
      const impl = baseUpload.getMockImplementation() as (a: unknown) => Promise<unknown>;
      baseUpload.mockImplementation(async (arg: never) => {
        const result = await impl(arg);
        await seedDepartment('DitulisSetelahSnapshot');
        return result;
      });

      await expect(
        restoreFromBackup({
          backupJobId: target.id,
          actorUserId: ADMIN_USER.id,
          deps: { storage },
        })
      ).rejects.toBeInstanceOf(RestoreRolledBackError);

      const depts = await ctx.db.select().from(departments);
      expect(depts.map((d) => d.name).sort()).toEqual([
        'DitulisSetelahSnapshot',
        'Kepegawaian',
        'Keuangan',
      ]);
      const pre = (await ctx.db.select().from(backupJobs)).find(
        (j) => j.triggerType === 'PRE_RESTORE'
      );
      expect(pre?.status).toBe('BERHASIL');
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'BACKUP_RESTORE_ROLLED_BACK' })
      );
      expect(await lockRows()).toEqual([]);
    });

    it('rejects an invalid target snapshot as a validation error and leaves the data as-is', async () => {
      await seedAdmin();
      await seedDepartment('Kepegawaian');
      const storage = createMemoryStorage();
      const target = await backupNow(storage);
      await seedDepartment('Keuangan');
      stored.set(target.storageKey!, Buffer.from('corrupt'));

      await expect(
        restoreFromBackup({
          backupJobId: target.id,
          actorUserId: ADMIN_USER.id,
          deps: { storage },
        })
      ).rejects.toBeInstanceOf(BackupValidationError);

      const depts = await ctx.db.select().from(departments);
      expect(depts.map((d) => d.name).sort()).toEqual(['Kepegawaian', 'Keuangan']);
      expect(await lockRows()).toEqual([]);
    });

    it('records the PRE_RESTORE row with createdBy null when the actor does not exist in the restored data', async () => {
      const storage = createMemoryStorage();
      const target = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: null,
        deps: { storage },
      }); // snapshot has no users
      await seedAdmin(); // actor created after the snapshot

      const result = await restoreFromBackup({
        backupJobId: target.id,
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });

      expect(await ctx.db.select().from(users)).toEqual([]);
      const [pre] = await ctx.db
        .select()
        .from(backupJobs)
        .where(eq(backupJobs.id, result.preRestoreBackupId));
      expect(pre.createdBy).toBeNull();
      expect(pre.status).toBe('BERHASIL');
    });

    it('aborts without touching data when the PRE_RESTORE snapshot fails, and releases the lock', async () => {
      await seedAdmin();
      const storage = createMemoryStorage();
      const target = await backupNow(storage);
      await seedDepartment('Keuangan');
      (storage.upload as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
        new Error('drive full')
      );

      await expect(
        restoreFromBackup({
          backupJobId: target.id,
          actorUserId: ADMIN_USER.id,
          deps: { storage },
        })
      ).rejects.toThrow('drive full');

      expect((await ctx.db.select().from(departments)).length).toBe(1);
      expect(await lockRows()).toEqual([]);
    });

    it('validates id, existence and status, and refuses while another run holds the lock', async () => {
      await expect(
        restoreFromBackup({ backupJobId: 'nope', actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupValidationError);
      await expect(
        restoreFromBackup({ backupJobId: MISSING_ID, actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupNotFoundError);

      const failed = await runBackupJob({
        triggerType: 'MANUAL',
        deps: {
          storage: createMemoryStorage({
            upload: vi.fn().mockRejectedValue(new Error('x')),
          }),
        },
      });
      await expect(
        restoreFromBackup({ backupJobId: failed.id, actorUserId: ADMIN_USER.id })
      ).rejects.toThrow('Hanya backup berstatus berhasil yang dapat di-restore');

      await acquireJobLock(ctx.db, 'backup');
      await expect(
        restoreFromBackup({ backupJobId: failed.id, actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupInProgressError);
      await expect(
        retryBackupJob({ failedJobId: failed.id, actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupInProgressError);
    });

    it('retryBackupJob rejects non-GAGAL jobs and runs a MANUAL backup for a GAGAL job', async () => {
      const ok = await runBackupJob({
        triggerType: 'MANUAL',
        deps: { storage: createMemoryStorage() },
      });
      await expect(
        retryBackupJob({ failedJobId: 'bad', actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupValidationError);
      await expect(
        retryBackupJob({ failedJobId: MISSING_ID, actorUserId: ADMIN_USER.id })
      ).rejects.toBeInstanceOf(BackupNotFoundError);
      await expect(
        retryBackupJob({ failedJobId: ok.id, actorUserId: ADMIN_USER.id })
      ).rejects.toThrow('Hanya backup berstatus gagal yang dapat diulang');

      const failed = await runBackupJob({
        triggerType: 'MANUAL',
        deps: {
          storage: createMemoryStorage({
            upload: vi.fn().mockRejectedValue(new Error('x')),
          }),
        },
      });
      await seedAdmin();
      const retried = await retryBackupJob({
        failedJobId: failed.id,
        actorUserId: ADMIN_USER.id,
        deps: { storage: createMemoryStorage() },
      });
      expect(retried.status).toBe('BERHASIL');
      expect(retried.triggerType).toBe('MANUAL');
      expect(retried.id).not.toBe(failed.id);
      expect(await lockRows()).toEqual([]);
    });
  });

  describe('listBackupJobs', () => {
    it('paginates newest-first and reports total/hasMore/latestBackup', async () => {
      const storage = createMemoryStorage();
      const ids: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(`2026-12-1${i + 1}T02:00:00Z`));
        ids.push((await runBackupJob({ triggerType: 'MANUAL', deps: { storage } })).id);
        vi.useRealTimers();
      }
      const page = await listBackupJobs({ limit: 1, offset: 1, db: ctx.db });
      expect(page.total).toBe(3);
      expect(page.items.map((i) => i.id)).toEqual([ids[1]]);
      expect(page.latestBackup?.id).toBe(ids[2]);
      expect(page.hasMore).toBe(true);
    });
  });

  describe('/api/backups/* routes RBAC and contracts', () => {
    it('enforces 401/403 ADMIN-only access across all /api/backups/* routes', async () => {
      const callAll = async () => [
        (await getBackupsRoute(new NextRequest('http://localhost:3000/api/backups'))).status,
        (await runBackupRoute()).status,
        (
          await retryBackupRoute(
            makeJsonRequest(`http://localhost:3000/api/backups/${MISSING_ID}/retry`),
            { params: Promise.resolve({ id: MISSING_ID }) }
          )
        ).status,
        (
          await restoreBackupRoute(
            makeJsonRequest(
              `http://localhost:3000/api/backups/${MISSING_ID}/restore`,
              { confirm: true }
            ),
            { params: Promise.resolve({ id: MISSING_ID }) }
          )
        ).status,
      ];

      mockRequireApiSession.mockResolvedValue({ response: unauthorizedResponse() });
      expect(await callAll()).toEqual([401, 401, 401, 401]);

      for (const user of [STAF_TU_USER, PIMPINAN_USER, BAGIAN_USER]) {
        mockRequireApiSession.mockImplementation(async (allowedRoles?: string[]) =>
          allowedRoles && !allowedRoles.includes(user.role)
            ? { response: forbiddenResponse() }
            : { user }
        );
        expect(await callAll()).toEqual([403, 403, 403, 403]);
      }
    });

    it('GET /api/backups returns latestBackup, items, total, and hasMore, and rejects bad pagination', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      const job = await runBackupJob({
        triggerType: 'MANUAL',
        deps: { storage: createMemoryStorage() },
      });

      const response = await getBackupsRoute(
        new NextRequest('http://localhost:3000/api/backups?limit=10&offset=0')
      );
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(json.latestBackup.id).toBe(job.id);
      expect(json.items).toHaveLength(1);
      expect(json.total).toBe(1);
      expect(json.hasMore).toBe(false);

      const bad = await getBackupsRoute(
        new NextRequest('http://localhost:3000/api/backups?limit=0')
      );
      expect(bad.status).toBe(400);
    });

    it('POST /api/backups/run returns 201 on success, 503 with backup row when Drive is disconnected, and 409 when locked', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      await seedAdmin();
      mockGetStorageProvider.mockReturnValue(createMemoryStorage());

      const okResponse = await runBackupRoute();
      expect(okResponse.status).toBe(201);
      expect((await okResponse.json()).backup.status).toBe('BERHASIL');

      mockGetStorageProvider.mockReturnValue(
        createMemoryStorage({
          upload: vi.fn().mockRejectedValue(new StorageDisconnectedError()),
        })
      );
      const errResponse = await runBackupRoute();
      expect(errResponse.status).toBe(503);
      const errJson = await errResponse.json();
      expect(errJson.error).toBe('Gagal, koneksi Drive terputus');
      expect(errJson.backup.status).toBe('GAGAL');

      await acquireJobLock(ctx.db, 'backup');
      const locked = await runBackupRoute();
      expect(locked.status).toBe(409);
      expect((await locked.json()).error).toBe(
        'Proses backup atau restore lain sedang berjalan'
      );
    });

    it('POST /api/backups/[id]/restore validates the body, returns 400 for an invalid snapshot, 500 with rolledBack on apply failure, and 200 on a clean restore', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      await seedAdmin();
      const storage = createMemoryStorage();
      mockGetStorageProvider.mockReturnValue(storage);
      const target = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });
      const call = (id: string, body: unknown) =>
        restoreBackupRoute(
          makeJsonRequest(`http://localhost:3000/api/backups/${id}/restore`, body),
          { params: Promise.resolve({ id }) }
        );

      expect((await call(target.id, {})).status).toBe(400);
      expect((await call(target.id, { confirm: false })).status).toBe(400);
      expect((await call('not-a-uuid', { confirm: true })).status).toBe(400);
      expect((await call(MISSING_ID, { confirm: true })).status).toBe(404);

      const original = stored.get(target.storageKey!)!;
      stored.set(target.storageKey!, Buffer.from('corrupt'));
      const invalid = await call(target.id, { confirm: true });
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toEqual({ error: 'Format file backup tidak valid' });

      const parsed = JSON.parse(gunzipSync(original).toString('utf8'));
      parsed.tables.users.push({ ...parsed.tables.users[0] });
      stored.set(
        target.storageKey!,
        gzipSync(Buffer.from(JSON.stringify(parsed), 'utf8'))
      );
      const rolledBack = await call(target.id, { confirm: true });
      expect(rolledBack.status).toBe(500);
      expect(await rolledBack.json()).toEqual({
        error: 'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
        rolledBack: true,
        preRestoreBackupId: expect.any(String),
      });

      // restore the real snapshot bytes: clean path
      const good = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: { storage },
      });
      const ok = await call(good.id, { confirm: true });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({
        ok: true,
        restoredFromId: good.id,
        preRestoreBackupId: expect.any(String),
      });
    });

    it('POST /api/backups/[id]/retry validates UUID, 404, 400 for non-failed, and 201', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      await seedAdmin();
      const call = (id: string) =>
        retryBackupRoute(
          makeJsonRequest(`http://localhost:3000/api/backups/${id}/retry`),
          { params: Promise.resolve({ id }) }
        );

      expect((await call('bad-id')).status).toBe(400);
      expect((await call(MISSING_ID)).status).toBe(404);

      const failed = await runBackupJob({
        triggerType: 'MANUAL',
        deps: {
          storage: createMemoryStorage({
            upload: vi.fn().mockRejectedValue(new Error('x')),
          }),
        },
      });
      mockGetStorageProvider.mockReturnValue(createMemoryStorage());
      const ok = await call(failed.id);
      expect(ok.status).toBe(201);
      const okJson = await ok.json();
      expect(okJson.backup.status).toBe('BERHASIL');
      expect((await call(okJson.backup.id)).status).toBe(400);
    });
  });
});
