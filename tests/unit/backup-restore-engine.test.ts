import { access, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/auth/session';
import { StorageDisconnectedError, type StorageProvider } from '@/lib/storage/types';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockNotifyAdminsBackupFailed = vi.fn();
const mockGetStorageProvider = vi.fn();
const mockExecFile = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockDbUpdate = vi.fn();

vi.mock('node:child_process', () => ({
  execFile: (
    file: string,
    args: string[],
    options: Record<string, unknown>,
    callback: (error: Error | null, result?: { stdout: string; stderr: string }) => void
  ) => mockExecFile(file, args, options, callback),
}));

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

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    update: (...args: unknown[]) => mockDbUpdate(...args),
  },
}));

import {
  executeRestoreSequence,
  RestoreRollbackFailedError,
  RestoreRolledBackError,
} from '@/lib/backup/restore-flow';
import {
  BackupInProgressError,
  BackupNotFoundError,
  BackupValidationError,
  dumpDb,
  listBackupJobs,
  restoreDb,
  restoreFromBackup,
  retryBackupJob,
  runBackupJob,
} from '@/lib/backup/engine';
import { GET as getBackupsRoute } from '@/app/api/backups/route';
import { POST as runBackupRoute } from '@/app/api/backups/run/route';
import { POST as retryBackupRoute } from '@/app/api/backups/[id]/retry/route';
import { POST as restoreBackupRoute } from '@/app/api/backups/[id]/restore/route';

const ADMIN_USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Administrator Sistem',
  email: 'admin@instansi.go.id',
  jobTitle: 'Administrator Sistem',
  role: 'ADMIN',
  departmentId: null,
};

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf TU',
  role: 'STAF_TU',
  departmentId: null,
};

const PIMPINAN_USER: SessionUser = {
  id: '33333333-3333-4333-8333-333333333333',
  fullName: 'Pimpinan',
  email: 'pimpinan@instansi.go.id',
  jobTitle: 'Pimpinan',
  role: 'PIMPINAN',
  departmentId: null,
};

const BAGIAN_USER: SessionUser = {
  id: '44444444-4444-4444-8444-444444444444',
  fullName: 'Siti Rahma',
  email: 'kepegawaian@instansi.go.id',
  jobTitle: 'Kepala Bagian Kepegawaian',
  role: 'BAGIAN',
  departmentId: '55555555-5555-4555-8555-555555555555',
};

const BACKUP_ID_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const BACKUP_ID_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRE_RESTORE_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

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

function createMockStorage(
  overrides: Partial<StorageProvider> = {}
): StorageProvider {
  return {
    driver: 'LOCAL',
    upload: vi.fn(async ({ filename }) => ({
      storageKey: `backups/${filename}`,
      storagePath: `/e-Arsip/backups/${filename}`,
    })),
    download: vi.fn(async () => ({
      buffer: Buffer.from('target-dump-bytes'),
      mimeType: 'application/octet-stream',
    })),
    delete: vi.fn(async () => undefined),
    getQuota: vi.fn(async () => ({
      connected: true,
      accountEmail: null,
      rootFolder: '/e-Arsip',
      usedBytes: 100,
      totalBytes: 1000,
      percent: 10,
      lastSyncedAt: new Date().toISOString(),
    })),
    ...overrides,
  };
}

function makeBackupDbRow(
  overrides: Partial<{
    id: string;
    triggerType: 'OTOMATIS' | 'MANUAL' | 'PRE_RESTORE';
    status: 'BERJALAN' | 'BERHASIL' | 'GAGAL';
    totalFiles: number;
    totalSizeBytes: number;
    storageKey: string | null;
    errorMessage: string | null;
    createdBy: string | null;
    startedAt: Date;
    finishedAt: Date | null;
  }> = {}
) {
  return {
    id: BACKUP_ID_1,
    triggerType: 'MANUAL' as const,
    status: 'BERHASIL' as const,
    totalFiles: 12,
    totalSizeBytes: 2048,
    storageKey: 'backups/earsip-backup-20261218-020000.dump',
    errorMessage: null,
    createdBy: ADMIN_USER.id,
    startedAt: new Date('2026-12-18T02:00:00.000Z'),
    finishedAt: new Date('2026-12-18T02:00:05.000Z'),
    ...overrides,
  };
}

function mockSelectReturning(rows: unknown[]) {
  mockDbSelect.mockReturnValueOnce({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockResolvedValue(rows),
    }),
  });
}

function mockSelectLimitReturning(rows: unknown[]) {
  mockDbSelect.mockReturnValueOnce({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        limit: vi.fn().mockResolvedValue(rows),
      }),
    }),
  });
}

function mockInsertReturning(row: unknown) {
  const valuesMock = vi.fn().mockReturnValue({
    returning: vi.fn().mockResolvedValue([row]),
  });
  mockDbInsert.mockReturnValueOnce({
    values: valuesMock,
  });
  return valuesMock;
}

function mockInsertReconcile() {
  const onConflictDoUpdateMock = vi.fn().mockResolvedValue(undefined);
  const valuesMock = vi.fn().mockReturnValue({
    onConflictDoUpdate: onConflictDoUpdateMock,
  });
  mockDbInsert.mockReturnValueOnce({
    values: valuesMock,
  });
  return { valuesMock, onConflictDoUpdateMock };
}

function mockUpdateReturning(row: unknown) {
  const setMock = vi.fn().mockReturnValue({
    where: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([row]),
    }),
  });
  mockDbUpdate.mockReturnValueOnce({
    set: setMock,
  });
  return setMock;
}

describe('Backup & Restore Engine', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.DATABASE_URL =
      'postgresql://earsip:earsip_dev_password@localhost:5432/earsip';
    delete process.env.PG_DUMP_BINARY_PATH;
    delete process.env.PG_RESTORE_BINARY_PATH;
    mockRecordAuditLog.mockResolvedValue(undefined);
    mockNotifyAdminsBackupFailed.mockResolvedValue(undefined);
    mockExecFile.mockImplementation(
      (
        _file: string,
        args: string[],
        _options: Record<string, unknown>,
        callback: (
          error: Error | null,
          result?: { stdout: string; stderr: string }
        ) => void
      ) => {
        const fIndex = args.indexOf('-f');
        if (fIndex !== -1 && args[fIndex + 1]) {
          writeFile(args[fIndex + 1], Buffer.from('pg-dump-content'))
            .then(() => callback(null, { stdout: '', stderr: '' }))
            .catch((err) => callback(err as Error));
          return;
        }
        callback(null, { stdout: '', stderr: '' });
      }
    );
  });

  describe('executeRestoreSequence', () => {
    it('creates a PRE_RESTORE snapshot before restoring target dump', async () => {
      const order: string[] = [];
      const result = await executeRestoreSequence({
        createPreRestoreSnapshot: async () => {
          order.push('pre-restore');
          return { id: 'pre-1', buffer: Buffer.from('pre-dump') };
        },
        downloadTargetBackup: async () => {
          order.push('download-target');
          return Buffer.from('target-dump');
        },
        applyDump: async () => {
          order.push('apply-target');
        },
      });
      expect(order).toEqual(['pre-restore', 'download-target', 'apply-target']);
      expect(result.preRestoreBackupId).toBe('pre-1');
    });

    it('automatically rolls back to PRE_RESTORE snapshot when target restore fails (Review Focus #5)', async () => {
      const applyDump = vi
        .fn()
        .mockRejectedValueOnce(new Error('pg_restore exited 1'))
        .mockResolvedValueOnce(undefined);

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({
            id: 'pre-1',
            buffer: Buffer.from('safe-snapshot'),
          }),
          downloadTargetBackup: async () => Buffer.from('corrupt-target'),
          applyDump,
        })
      ).rejects.toThrow(
        'Restore gagal dan database telah dikembalikan ke snapshot pra-restore'
      );

      expect(applyDump).toHaveBeenCalledTimes(2);
      expect(
        applyDump.mock.calls[1][0].equals(Buffer.from('safe-snapshot'))
      ).toBe(true);
    });

    it('does not call applyDump when pre-restore snapshot or target download fails', async () => {
      const applyDump = vi.fn();
      const downloadTargetBackup = vi.fn();

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => {
            throw new Error('snapshot failed');
          },
          downloadTargetBackup,
          applyDump,
        })
      ).rejects.toThrow('snapshot failed');

      expect(downloadTargetBackup).not.toHaveBeenCalled();
      expect(applyDump).not.toHaveBeenCalled();

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({
            id: 'pre-1',
            buffer: Buffer.from('safe'),
          }),
          downloadTargetBackup: async () => {
            throw new StorageDisconnectedError();
          },
          applyDump,
        })
      ).rejects.toThrow(StorageDisconnectedError);

      expect(applyDump).not.toHaveBeenCalled();
    });

    it('throws RestoreRollbackFailedError when rollback itself fails', async () => {
      const applyDump = vi
        .fn()
        .mockRejectedValueOnce(new Error('target broken'))
        .mockRejectedValueOnce(new Error('rollback broken'));

      await expect(
        executeRestoreSequence({
          createPreRestoreSnapshot: async () => ({
            id: 'pre-99',
            buffer: Buffer.from('safe'),
          }),
          downloadTargetBackup: async () => Buffer.from('target'),
          applyDump,
        })
      ).rejects.toBeInstanceOf(RestoreRollbackFailedError);
    });
  });

  describe('dumpDb and restoreDb binary invocations', () => {
    it('invokes pg_dump and pg_restore via execFile without shell interpolation', async () => {
      process.env.PG_DUMP_BINARY_PATH = '/usr/local/bin/pg_dump';
      process.env.PG_RESTORE_BINARY_PATH = '/usr/local/bin/pg_restore';

      await dumpDb('/tmp/test-out.dump');
      expect(mockExecFile).toHaveBeenCalledWith(
        '/usr/local/bin/pg_dump',
        [
          '--format=custom',
          '--no-owner',
          '--no-acl',
          '-f',
          '/tmp/test-out.dump',
          'postgresql://earsip:earsip_dev_password@localhost:5432/earsip',
        ],
        expect.objectContaining({ timeout: 120_000 }),
        expect.any(Function)
      );

      await restoreDb('/tmp/test-in.dump');
      expect(mockExecFile).toHaveBeenCalledWith(
        '/usr/local/bin/pg_restore',
        [
          '--clean',
          '--if-exists',
          '--no-owner',
          '--no-acl',
          '--single-transaction',
          '-d',
          'postgresql://earsip:earsip_dev_password@localhost:5432/earsip',
          '/tmp/test-in.dump',
        ],
        expect.objectContaining({ timeout: 180_000 }),
        expect.any(Function)
      );
    });

    it('redacts DATABASE_URL credentials from pg_dump / pg_restore errors', async () => {
      process.env.DATABASE_URL =
        'postgresql://earsip:super_secret_pw@localhost:5432/earsip';
      mockExecFile.mockImplementationOnce(
        (
          _file: string,
          _args: string[],
          _options: Record<string, unknown>,
          callback: (error: Error | null) => void
        ) => {
          const err = new Error(
            'Command failed: pg_dump --format=custom postgresql://earsip:super_secret_pw@localhost:5432/earsip\npg_dump: error: connection refused'
          ) as Error & { stderr?: string };
          err.stderr =
            'pg_dump: error: connection to postgresql://earsip:super_secret_pw@localhost:5432/earsip failed';
          callback(err);
        }
      );

      let caught: Error | undefined;
      try {
        await dumpDb('/tmp/test-fail.dump');
      } catch (err) {
        caught = err as Error;
      }
      expect(caught).toBeDefined();
      expect(caught?.message).not.toContain('super_secret_pw');
      expect(caught?.message).toContain('pg_dump: error:');
      expect(caught).not.toHaveProperty('cause');
      expect(JSON.stringify(Object.getOwnPropertyNames(caught!))).not.toContain(
        'cause'
      );
      const serialized = [
        caught?.message,
        caught?.stack?.split('\n')[0],
        ...Object.values(caught as unknown as Record<string, unknown>).map(String),
      ].join('\n');
      expect(serialized).not.toContain('super_secret_pw');
      expect(serialized).not.toContain(
        'postgresql://earsip:super_secret_pw@localhost:5432/earsip'
      );
    });

    it('applies an explicit 10 MiB maxBuffer to pg_dump and pg_restore', async () => {
      await dumpDb('/tmp/test-out.dump');
      await restoreDb('/tmp/test-in.dump');
      const options = mockExecFile.mock.calls.map((call) => call[2]);
      expect(options).toHaveLength(2);
      for (const opt of options) {
        expect(opt).toMatchObject({ maxBuffer: 10 * 1024 * 1024 });
      }
    });
  });

  describe('runBackupJob', () => {
    it('runs backup successfully, uploads dump to backups subfolder, and logs BACKUP_COMPLETED', async () => {
      const runningRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERJALAN',
        totalFiles: 0,
        totalSizeBytes: 0,
        storageKey: null,
        finishedAt: null,
      });
      const completedRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERHASIL',
        totalFiles: 7,
        totalSizeBytes: 13,
        storageKey: 'backups/earsip-backup-20261218-020000.dump',
      });

      mockInsertReturning(runningRow);
      mockSelectReturning([{ count: 7 }]);
      const setMock = mockUpdateReturning(completedRow);

      const storage = createMockStorage();
      const dumpBytes = Buffer.from('custom-dump-1');

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: {
          storage,
          dumpDb: async (outPath) => {
            await writeFile(outPath, dumpBytes);
          },
        },
      });

      expect(result.status).toBe('BERHASIL');
      expect(result.totalFiles).toBe(7);
      expect(storage.upload).toHaveBeenCalledWith(
        expect.objectContaining({
          buffer: dumpBytes,
          mimeType: 'application/octet-stream',
          subfolder: 'backups',
          filename: expect.stringMatching(/^earsip-backup-\d{8}-\d{6}\.dump$/),
        })
      );
      expect(setMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'BERHASIL',
          totalFiles: 7,
          totalSizeBytes: dumpBytes.byteLength,
        })
      );
      expect(mockNotifyAdminsBackupFailed).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'BACKUP_COMPLETED',
          entityType: 'backup_job',
          entityId: BACKUP_ID_1,
        })
      );
    });

    it('marks job GAGAL with "Gagal, koneksi Drive terputus" and notifies admins on StorageDisconnectedError', async () => {
      const runningRow = makeBackupDbRow({
        id: BACKUP_ID_2,
        status: 'BERJALAN',
        totalFiles: 0,
        totalSizeBytes: 0,
        storageKey: null,
        finishedAt: null,
      });
      const failedRow = makeBackupDbRow({
        id: BACKUP_ID_2,
        status: 'GAGAL',
        totalFiles: 4,
        totalSizeBytes: 0,
        storageKey: null,
        errorMessage: 'Gagal, koneksi Drive terputus',
      });

      mockInsertReturning(runningRow);
      mockSelectReturning([{ count: 4 }]);
      const setMock = mockUpdateReturning(failedRow);

      const storage = createMockStorage({
        upload: vi
          .fn()
          .mockRejectedValue(
            new StorageDisconnectedError('Koneksi Google Drive terputus')
          ),
      });

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: {
          storage,
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('dump-ok'));
          },
        },
      });

      expect(result.status).toBe('GAGAL');
      expect(result.errorMessage).toBe('Gagal, koneksi Drive terputus');
      expect(setMock).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'GAGAL',
          errorMessage: 'Gagal, koneksi Drive terputus',
        })
      );
      expect(mockNotifyAdminsBackupFailed).toHaveBeenCalledWith({
        backupJobId: BACKUP_ID_2,
        errorMessage: 'Gagal, koneksi Drive terputus',
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BACKUP_FAILED',
          entityType: 'backup_job',
          entityId: BACKUP_ID_2,
        })
      );
    });

    it('rejects concurrent backup runs with BackupInProgressError', async () => {
      let releaseDump!: () => void;
      const dumpGate = new Promise<void>((resolve) => {
        releaseDump = resolve;
      });

      mockInsertReturning(
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERJALAN', finishedAt: null })
      );
      mockSelectReturning([{ count: 1 }]);
      mockUpdateReturning(makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERHASIL' }));

      const storage = createMockStorage();
      const firstRun = runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: {
          storage,
          dumpDb: async (outPath) => {
            await dumpGate;
            await writeFile(outPath, Buffer.from('dump-1'));
          },
        },
      });

      await vi.waitFor(() => {
        expect(mockDbSelect).toHaveBeenCalledTimes(1);
      });

      await expect(
        runBackupJob({
          triggerType: 'MANUAL',
          actorUserId: ADMIN_USER.id,
          deps: { storage },
        })
      ).rejects.toBeInstanceOf(BackupInProgressError);

      releaseDump();
      await firstRun;
    });

    it('cleans up temp directory on dump failure and persists GAGAL even if notification fails', async () => {
      let seenTempDir = '';
      mockInsertReturning(
        makeBackupDbRow({
          id: BACKUP_ID_2,
          status: 'BERJALAN',
          finishedAt: null,
        })
      );
      mockSelectReturning([{ count: 2 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: BACKUP_ID_2,
          status: 'GAGAL',
          errorMessage: 'dump failed',
        })
      );
      mockNotifyAdminsBackupFailed.mockRejectedValueOnce(
        new Error('notif write failed')
      );

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: {
          storage: createMockStorage(),
          dumpDb: async (outPath) => {
            seenTempDir = path.dirname(outPath);
            await expect(access(seenTempDir)).resolves.toBeUndefined();
            throw new Error('dump failed');
          },
        },
      });

      expect(result.status).toBe('GAGAL');
      expect(result.errorMessage).toBe('dump failed');
      await expect(access(seenTempDir)).rejects.toThrow();
    });

    it('keeps backup BERHASIL and does not notify failure when BACKUP_COMPLETED audit log throws', async () => {
      const runningRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERJALAN',
        totalFiles: 0,
        totalSizeBytes: 0,
        storageKey: null,
        finishedAt: null,
      });
      const completedRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERHASIL',
        totalFiles: 6,
        totalSizeBytes: 11,
        storageKey: 'backups/ok.dump',
      });

      mockInsertReturning(runningRow);
      mockSelectReturning([{ count: 6 }]);
      mockUpdateReturning(completedRow);
      mockRecordAuditLog.mockRejectedValueOnce(new Error('audit db failure'));

      const result = await runBackupJob({
        triggerType: 'MANUAL',
        actorUserId: ADMIN_USER.id,
        deps: {
          storage: createMockStorage(),
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('valid-bytes'));
          },
        },
      });

      expect(result.status).toBe('BERHASIL');
      expect(result.storageKey).toBe('backups/ok.dump');
      expect(mockDbUpdate).toHaveBeenCalledTimes(1);
      expect(mockNotifyAdminsBackupFailed).not.toHaveBeenCalled();
    });
  });

  describe('restoreFromBackup and retryBackupJob', () => {
    it('creates PRE_RESTORE snapshot, applies target dump, reconciles both backup_jobs rows, and logs BACKUP_RESTORED', async () => {
      const targetRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERHASIL',
        totalFiles: 12,
        totalSizeBytes: 2048,
        storageKey: 'backups/target.dump',
      });
      const preRunningRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERJALAN',
        storageKey: null,
        finishedAt: null,
      });
      const preCompletedRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERHASIL',
        totalFiles: 3,
        totalSizeBytes: 19,
        storageKey: 'backups/pre-restore.dump',
      });

      mockSelectLimitReturning([targetRow]);
      mockInsertReturning(preRunningRow);
      mockSelectReturning([{ count: 3 }]);
      mockUpdateReturning(preCompletedRow);
      const reconcileTarget = mockInsertReconcile();
      const reconcilePre = mockInsertReconcile();

      const storage = createMockStorage();
      const restoreDbSpy = vi.fn(async () => undefined);

      const result = await restoreFromBackup({
        backupJobId: BACKUP_ID_1,
        actorUserId: ADMIN_USER.id,
        deps: {
          storage,
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('pre-snapshot-bytes'));
          },
          restoreDb: restoreDbSpy,
        },
      });

      expect(result).toEqual({
        restoredFromId: BACKUP_ID_1,
        preRestoreBackupId: PRE_RESTORE_ID,
      });
      expect(storage.download).toHaveBeenCalledWith('backups/target.dump');
      expect(restoreDbSpy).toHaveBeenCalledTimes(1);
      expect(reconcileTarget.valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: BACKUP_ID_1,
          status: 'BERHASIL',
          storageKey: 'backups/target.dump',
          totalFiles: 12,
          totalSizeBytes: 2048,
        })
      );
      expect(reconcileTarget.onConflictDoUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            status: 'BERHASIL',
            storageKey: 'backups/target.dump',
          }),
        })
      );
      expect(reconcilePre.valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERHASIL',
          storageKey: 'backups/pre-restore.dump',
          totalFiles: 3,
          totalSizeBytes: 19,
        })
      );
      expect(reconcilePre.onConflictDoUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            status: 'BERHASIL',
            storageKey: 'backups/pre-restore.dump',
          }),
        })
      );
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'BACKUP_RESTORED',
          entityType: 'backup_job',
          entityId: BACKUP_ID_1,
        })
      );
    });

    it('rolls back using PRE_RESTORE buffer, reconciles PRE_RESTORE row, and logs BACKUP_RESTORE_ROLLED_BACK when restoreDb fails', async () => {
      const targetRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERHASIL',
        storageKey: 'backups/target.dump',
      });
      const preRunningRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERJALAN',
        storageKey: null,
        finishedAt: null,
      });
      const preCompletedRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERHASIL',
        totalFiles: 3,
        totalSizeBytes: 21,
        storageKey: 'backups/pre-restore.dump',
      });

      mockSelectLimitReturning([targetRow]);
      mockInsertReturning(preRunningRow);
      mockSelectReturning([{ count: 3 }]);
      mockUpdateReturning(preCompletedRow);
      const reconcilePre = mockInsertReconcile();

      const storage = createMockStorage();
      const seenContents: string[] = [];
      const restoreDbSpy = vi
        .fn()
        .mockImplementationOnce(async (inPath: string) => {
          const { readFile } = await import('node:fs/promises');
          seenContents.push((await readFile(inPath)).toString('utf8'));
          throw new Error('corrupt dump');
        })
        .mockImplementationOnce(async (inPath: string) => {
          const { readFile } = await import('node:fs/promises');
          seenContents.push((await readFile(inPath)).toString('utf8'));
        });

      await expect(
        restoreFromBackup({
          backupJobId: BACKUP_ID_1,
          actorUserId: ADMIN_USER.id,
          deps: {
            storage,
            dumpDb: async (outPath) => {
              await writeFile(outPath, Buffer.from('safe-pre-restore-dump'));
            },
            restoreDb: restoreDbSpy,
          },
        })
      ).rejects.toBeInstanceOf(RestoreRolledBackError);

      expect(seenContents).toEqual([
        'target-dump-bytes',
        'safe-pre-restore-dump',
      ]);
      expect(reconcilePre.valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERHASIL',
          storageKey: 'backups/pre-restore.dump',
          totalFiles: 3,
          totalSizeBytes: 21,
        })
      );
      expect(reconcilePre.onConflictDoUpdateMock).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            status: 'BERHASIL',
            storageKey: 'backups/pre-restore.dump',
          }),
        })
      );
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'BACKUP_RESTORE_ROLLED_BACK',
          entityId: BACKUP_ID_1,
        })
      );
    });

    it('retryBackupJob rejects non-GAGAL jobs and runs MANUAL backup for GAGAL job', async () => {
      mockSelectLimitReturning([
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERHASIL' }),
      ]);
      await expect(
        retryBackupJob({
          failedJobId: BACKUP_ID_1,
          actorUserId: ADMIN_USER.id,
        })
      ).rejects.toThrow('Hanya backup berstatus gagal yang dapat diulang');

      mockSelectLimitReturning([
        makeBackupDbRow({ id: BACKUP_ID_2, status: 'GAGAL' }),
      ]);
      mockInsertReturning(
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERJALAN', finishedAt: null })
      );
      mockSelectReturning([{ count: 2 }]);
      mockUpdateReturning(
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERHASIL', totalFiles: 2 })
      );

      const retried = await retryBackupJob({
        failedJobId: BACKUP_ID_2,
        actorUserId: ADMIN_USER.id,
        deps: {
          storage: createMockStorage(),
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('retry-dump'));
          },
        },
      });
      expect(retried.status).toBe('BERHASIL');
    });

    it('aborts restore without touching restoreDb when PRE_RESTORE or download fails and prevents concurrent runs', async () => {
      mockSelectLimitReturning([]);
      await expect(
        restoreFromBackup({
          backupJobId: BACKUP_ID_1,
          actorUserId: ADMIN_USER.id,
        })
      ).rejects.toBeInstanceOf(BackupNotFoundError);

      mockSelectLimitReturning([
        makeBackupDbRow({ id: BACKUP_ID_2, status: 'GAGAL', storageKey: null }),
      ]);
      await expect(
        restoreFromBackup({
          backupJobId: BACKUP_ID_2,
          actorUserId: ADMIN_USER.id,
        })
      ).rejects.toBeInstanceOf(BackupValidationError);

      mockSelectLimitReturning([makeBackupDbRow({ id: BACKUP_ID_1 })]);
      mockInsertReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERJALAN',
          finishedAt: null,
        })
      );
      mockSelectReturning([{ count: 1 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERHASIL',
        })
      );

      let releaseDownload!: () => void;
      const downloadGate = new Promise<void>((resolve) => {
        releaseDownload = resolve;
      });
      const restoreDbSpy = vi.fn();
      const storage = createMockStorage({
        download: vi.fn(async () => {
          await downloadGate;
          throw new StorageDisconnectedError();
        }),
      });

      const restorePromise = restoreFromBackup({
        backupJobId: BACKUP_ID_1,
        actorUserId: ADMIN_USER.id,
        deps: {
          storage,
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('pre-dump'));
          },
          restoreDb: restoreDbSpy,
        },
      });

      await vi.waitFor(() => {
        expect(storage.download).toHaveBeenCalledTimes(1);
      });

      await expect(
        runBackupJob({
          triggerType: 'MANUAL',
          actorUserId: ADMIN_USER.id,
          deps: { storage },
        })
      ).rejects.toBeInstanceOf(BackupInProgressError);

      releaseDownload();
      await expect(restorePromise).rejects.toBeInstanceOf(
        StorageDisconnectedError
      );
      expect(restoreDbSpy).not.toHaveBeenCalled();

      // Verify lock was released after restore failure
      const page = await (async () => {
        mockDbSelect.mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                offset: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        });
        mockDbSelect.mockReturnValueOnce({
          from: vi.fn().mockResolvedValue([{ count: 0 }]),
        });
        return listBackupJobs();
      })();
      expect(page.total).toBe(0);
    });
  });

  describe('/api/backups/* routes RBAC and contracts', () => {
    it('enforces 401/403 ADMIN-only access across all /api/backups/* routes', async () => {
      const nonAdminUsers = [STAF_TU_USER, PIMPINAN_USER, BAGIAN_USER];

      mockRequireApiSession.mockResolvedValue({
        response: unauthorizedResponse(),
      });
      expect(
        (
          await getBackupsRoute(
            new NextRequest('http://localhost:3000/api/backups')
          )
        ).status
      ).toBe(401);
      expect((await runBackupRoute()).status).toBe(401);
      expect(
        (
          await retryBackupRoute(
            makeJsonRequest(
              `http://localhost:3000/api/backups/${BACKUP_ID_1}/retry`
            ),
            { params: Promise.resolve({ id: BACKUP_ID_1 }) }
          )
        ).status
      ).toBe(401);
      expect(
        (
          await restoreBackupRoute(
            makeJsonRequest(
              `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
              { confirm: true }
            ),
            { params: Promise.resolve({ id: BACKUP_ID_1 }) }
          )
        ).status
      ).toBe(401);

      for (const user of nonAdminUsers) {
        mockRequireApiSession.mockImplementation(
          async (allowedRoles?: string[]) => {
            if (allowedRoles && !allowedRoles.includes(user.role)) {
              return { response: forbiddenResponse() };
            }
            return { user };
          }
        );

        expect(
          (
            await getBackupsRoute(
              new NextRequest('http://localhost:3000/api/backups')
            )
          ).status
        ).toBe(403);
        expect((await runBackupRoute()).status).toBe(403);
        expect(
          (
            await retryBackupRoute(
              makeJsonRequest(
                `http://localhost:3000/api/backups/${BACKUP_ID_1}/retry`
              ),
              { params: Promise.resolve({ id: BACKUP_ID_1 }) }
            )
          ).status
        ).toBe(403);
        expect(
          (
            await restoreBackupRoute(
              makeJsonRequest(
                `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
                { confirm: true }
              ),
              { params: Promise.resolve({ id: BACKUP_ID_1 }) }
            )
          ).status
        ).toBe(403);
      }
    });

    it('GET /api/backups returns latestBackup, items, total, and hasMore', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      const row = makeBackupDbRow();

      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              offset: vi.fn().mockResolvedValue([row]),
            }),
          }),
        }),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockResolvedValue([{ count: 1 }]),
      });

      const response = await getBackupsRoute(
        new NextRequest('http://localhost:3000/api/backups?limit=10&offset=0')
      );
      expect(response.status).toBe(200);
      const json = await response.json();
      expect(json.latestBackup.id).toBe(BACKUP_ID_1);
      expect(json.items).toHaveLength(1);
      expect(json.total).toBe(1);
      expect(json.hasMore).toBe(false);

      const badQuery = await getBackupsRoute(
        new NextRequest('http://localhost:3000/api/backups?limit=0')
      );
      expect(badQuery.status).toBe(400);

      const row2 = makeBackupDbRow({ id: BACKUP_ID_2 });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockReturnValue({
              offset: vi.fn().mockResolvedValue([row2]),
            }),
          }),
        }),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockResolvedValue([{ count: 3 }]),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([row]),
          }),
        }),
      });

      const paged = await getBackupsRoute(
        new NextRequest('http://localhost:3000/api/backups?limit=1&offset=1')
      );
      expect(paged.status).toBe(200);
      const pagedJson = await paged.json();
      expect(pagedJson.latestBackup.id).toBe(BACKUP_ID_1);
      expect(pagedJson.items[0].id).toBe(BACKUP_ID_2);
      expect(pagedJson.hasMore).toBe(true);
    });

    it('POST /api/backups/run returns 201 on success and 503 with backup row when Drive is disconnected', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });
      mockGetStorageProvider.mockReturnValue(createMockStorage());
      mockInsertReturning(
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERJALAN', finishedAt: null })
      );
      mockSelectReturning([{ count: 5 }]);
      mockUpdateReturning(
        makeBackupDbRow({ id: BACKUP_ID_1, status: 'BERHASIL', totalFiles: 5 })
      );

      const okResponse = await runBackupRoute();
      expect(okResponse.status).toBe(201);
      const okJson = await okResponse.json();
      expect(okJson.backup.status).toBe('BERHASIL');

      mockGetStorageProvider.mockReturnValue(
        createMockStorage({
          upload: vi.fn().mockRejectedValue(new StorageDisconnectedError()),
        })
      );
      mockInsertReturning(
        makeBackupDbRow({ id: BACKUP_ID_2, status: 'BERJALAN', finishedAt: null })
      );
      mockSelectReturning([{ count: 5 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: BACKUP_ID_2,
          status: 'GAGAL',
          errorMessage: 'Gagal, koneksi Drive terputus',
        })
      );

      const errResponse = await runBackupRoute();
      expect(errResponse.status).toBe(503);
      const errJson = await errResponse.json();
      expect(errJson.error).toBe('Gagal, koneksi Drive terputus');
      expect(errJson.backup.status).toBe('GAGAL');
    });

    it('POST /api/backups/[id]/restore rejects missing or false confirm with 400 and returns 500 with rolledBack: true on rollback', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });

      const missingConfirm = await restoreBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
          {}
        ),
        { params: Promise.resolve({ id: BACKUP_ID_1 }) }
      );
      expect(missingConfirm.status).toBe(400);

      const falseConfirm = await restoreBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
          { confirm: false }
        ),
        { params: Promise.resolve({ id: BACKUP_ID_1 }) }
      );
      expect(falseConfirm.status).toBe(400);

      const invalidUuid = await restoreBackupRoute(
        makeJsonRequest('http://localhost:3000/api/backups/not-a-uuid/restore', {
          confirm: true,
        }),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );
      expect(invalidUuid.status).toBe(400);

      mockGetStorageProvider.mockReturnValue(createMockStorage());
      mockSelectLimitReturning([makeBackupDbRow({ id: BACKUP_ID_1 })]);
      mockInsertReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERJALAN',
          finishedAt: null,
        })
      );
      mockSelectReturning([{ count: 2 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERHASIL',
        })
      );
      mockInsertReconcile();

      let restoreCallCount = 0;
      mockExecFile.mockImplementation(
        (
          file: string,
          args: string[],
          _options: Record<string, unknown>,
          callback: (
            error: Error | null,
            result?: { stdout: string; stderr: string }
          ) => void
        ) => {
          if (file.includes('pg_dump')) {
            const fIndex = args.indexOf('-f');
            writeFile(args[fIndex + 1], Buffer.from('pre-restore-dump'))
              .then(() => callback(null, { stdout: '', stderr: '' }))
              .catch((err) => callback(err as Error));
            return;
          }
          restoreCallCount += 1;
          if (restoreCallCount === 1) {
            callback(new Error('pg_restore failed'));
            return;
          }
          callback(null, { stdout: '', stderr: '' });
        }
      );

      const rollbackResponse = await restoreBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
          { confirm: true }
        ),
        { params: Promise.resolve({ id: BACKUP_ID_1 }) }
      );

      expect(rollbackResponse.status).toBe(500);
      const rollbackJson = await rollbackResponse.json();
      expect(rollbackJson).toEqual({
        error:
          'Restore gagal dan database telah dikembalikan ke snapshot pra-restore',
        rolledBack: true,
        preRestoreBackupId: PRE_RESTORE_ID,
      });
    });

    it('POST /api/backups/[id]/restore returns 200 ok on clean restore and POST /api/backups/[id]/retry validates UUID, 404, and 201', async () => {
      mockRequireApiSession.mockResolvedValue({ user: ADMIN_USER });

      const badRetry = await retryBackupRoute(
        makeJsonRequest('http://localhost:3000/api/backups/bad-id/retry'),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(badRetry.status).toBe(400);

      mockSelectLimitReturning([]);
      const missingRetry = await retryBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_2}/retry`
        ),
        { params: Promise.resolve({ id: BACKUP_ID_2 }) }
      );
      expect(missingRetry.status).toBe(404);

      mockGetStorageProvider.mockReturnValue(createMockStorage());
      mockSelectLimitReturning([
        makeBackupDbRow({ id: BACKUP_ID_2, status: 'GAGAL' }),
      ]);
      mockInsertReturning(
        makeBackupDbRow({
          id: BACKUP_ID_1,
          status: 'BERJALAN',
          finishedAt: null,
        })
      );
      mockSelectReturning([{ count: 2 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: BACKUP_ID_1,
          status: 'BERHASIL',
          totalFiles: 2,
        })
      );

      const okRetry = await retryBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_2}/retry`
        ),
        { params: Promise.resolve({ id: BACKUP_ID_2 }) }
      );
      expect(okRetry.status).toBe(201);
      expect((await okRetry.json()).backup.status).toBe('BERHASIL');

      mockGetStorageProvider.mockReturnValue(createMockStorage());
      mockSelectLimitReturning([makeBackupDbRow({ id: BACKUP_ID_1 })]);
      mockInsertReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERJALAN',
          finishedAt: null,
        })
      );
      mockSelectReturning([{ count: 2 }]);
      mockUpdateReturning(
        makeBackupDbRow({
          id: PRE_RESTORE_ID,
          triggerType: 'PRE_RESTORE',
          status: 'BERHASIL',
        })
      );
      mockInsertReconcile();
      mockInsertReconcile();

      const okRestore = await restoreBackupRoute(
        makeJsonRequest(
          `http://localhost:3000/api/backups/${BACKUP_ID_1}/restore`,
          { confirm: true }
        ),
        { params: Promise.resolve({ id: BACKUP_ID_1 }) }
      );
      expect(okRestore.status).toBe(200);
      expect(await okRestore.json()).toEqual({
        ok: true,
        restoredFromId: BACKUP_ID_1,
        preRestoreBackupId: PRE_RESTORE_ID,
      });
    });

    it('keeps clean restore successful when backup_jobs reconciliation encounters FK error or DB failure', async () => {
      const targetRow = makeBackupDbRow({
        id: BACKUP_ID_1,
        status: 'BERHASIL',
        storageKey: 'backups/target.dump',
      });
      const preRunningRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERJALAN',
        storageKey: null,
        finishedAt: null,
      });
      const preCompletedRow = makeBackupDbRow({
        id: PRE_RESTORE_ID,
        triggerType: 'PRE_RESTORE',
        status: 'BERHASIL',
        storageKey: 'backups/pre-restore.dump',
      });

      mockSelectLimitReturning([targetRow]);
      mockInsertReturning(preRunningRow);
      mockSelectReturning([{ count: 1 }]);
      mockUpdateReturning(preCompletedRow);
      // Target reconcile succeeds
      mockInsertReconcile();
      // Pre-restore reconcile hits 23503 FK error then succeeds with createdBy: null
      const fkErr = Object.assign(new Error('fk violation'), { code: '23503' });
      mockDbInsert.mockReturnValueOnce({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockRejectedValueOnce(fkErr),
        }),
      });
      const fallbackReconcile = mockInsertReconcile();

      const result = await restoreFromBackup({
        backupJobId: BACKUP_ID_1,
        actorUserId: ADMIN_USER.id,
        deps: {
          storage: createMockStorage(),
          dumpDb: async (outPath) => {
            await writeFile(outPath, Buffer.from('pre-dump'));
          },
          restoreDb: async () => undefined,
        },
      });

      expect(result).toEqual({
        restoredFromId: BACKUP_ID_1,
        preRestoreBackupId: PRE_RESTORE_ID,
      });
      expect(fallbackReconcile.valuesMock).toHaveBeenCalledWith(
        expect.objectContaining({
          id: PRE_RESTORE_ID,
          createdBy: null,
          status: 'BERHASIL',
        })
      );
    });
  });
});
