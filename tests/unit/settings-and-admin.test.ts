import bcrypt from 'bcryptjs';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockDbUpdate = vi.fn();
const mockDbDelete = vi.fn();
const mockDbTransaction = vi.fn();

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock('@/lib/audit', () => ({
  recordAuditLog: (...args: unknown[]) => mockRecordAuditLog(...args),
}));

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    update: (...args: unknown[]) => mockDbUpdate(...args),
    delete: (...args: unknown[]) => mockDbDelete(...args),
    transaction: (...args: unknown[]) => mockDbTransaction(...args),
  },
}));

import { DEFAULT_AI_DATE_PROMPT } from '@/db/schema';
import {
  assertNotRemovingLastAdmin,
  LastAdminGuardError,
} from '@/lib/admin/guards';
import { updateSettingsSchema } from '@/lib/settings/validation';
import {
  GET as getSettingsRoute,
  PATCH as patchSettingsRoute,
} from '@/app/api/settings/route';
import { POST as postAiTestRoute } from '@/app/api/settings/ai-test/route';
import {
  GET as getDepartmentsRoute,
  POST as postDepartmentRoute,
} from '@/app/api/admin/departments/route';
import {
  DELETE as deleteDepartmentRoute,
  PATCH as patchDepartmentRoute,
} from '@/app/api/admin/departments/[id]/route';
import {
  GET as getUsersRoute,
  POST as postUserRoute,
} from '@/app/api/admin/users/route';
import { PATCH as patchUserRoute } from '@/app/api/admin/users/[id]/route';

const ADMIN_USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Administrator Sistem',
  email: 'admin@instansi.go.id',
  jobTitle: 'Administrator Sistem',
  role: 'ADMIN',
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

const DEPT_ID = '55555555-5555-4555-8555-555555555555';
const TARGET_USER_ID = '66666666-6666-4666-8666-666666666666';
const SECOND_ADMIN_ID = '77777777-7777-4777-8777-777777777777';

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

function makeJsonRequest(
  url: string,
  method: 'POST' | 'PATCH' | 'DELETE',
  body?: unknown
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe('updateSettingsSchema', () => {
  it('enforces maxUploadSizeMb 1..100 and aiDatePrompt <= 1000 chars', () => {
    expect(updateSettingsSchema.safeParse({ maxUploadSizeMb: 0 }).success).toBe(
      false
    );
    expect(
      updateSettingsSchema.safeParse({ maxUploadSizeMb: 101 }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({ maxUploadSizeMb: 15.5 }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        maxUploadSizeMb: 15,
        aiDatePrompt: 'a'.repeat(1001),
      }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        aiDatePrompt: '   ',
      }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        backupFrequency: 'HOURLY',
      }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        backupTime: '24:00',
      }).success
    ).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        backupTime: '2:00',
      }).success
    ).toBe(false);
    expect(updateSettingsSchema.safeParse({}).success).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        maxUploadSizeMb: 15,
        aiDatePrompt: 'Baca tanggal surat',
        autoBackupEnabled: true,
        backupFrequency: 'DAILY',
        backupTime: '02:00',
      }).success
    ).toBe(true);
  });
});

describe('assertNotRemovingLastAdmin', () => {
  it('throws when demoting or deactivating the sole active admin (Review Focus #4)', () => {
    expect(() =>
      assertNotRemovingLastAdmin({
        targetWasActiveAdmin: true,
        remainingActiveAdmins: 1,
        nextRole: 'STAF_TU',
        nextIsActive: true,
      })
    ).toThrow(LastAdminGuardError);

    expect(() =>
      assertNotRemovingLastAdmin({
        targetWasActiveAdmin: true,
        remainingActiveAdmins: 1,
        nextRole: 'STAF_TU',
        nextIsActive: true,
      })
    ).toThrow('Minimal harus ada satu Administrator aktif');

    expect(() =>
      assertNotRemovingLastAdmin({
        targetWasActiveAdmin: true,
        remainingActiveAdmins: 1,
        nextRole: 'ADMIN',
        nextIsActive: false,
      })
    ).toThrow('Minimal harus ada satu Administrator aktif');

    expect(() =>
      assertNotRemovingLastAdmin({
        targetWasActiveAdmin: true,
        remainingActiveAdmins: 1,
        nextRole: 'ADMIN',
        nextIsActive: true,
      })
    ).not.toThrow();

    expect(() =>
      assertNotRemovingLastAdmin({
        targetWasActiveAdmin: true,
        remainingActiveAdmins: 2,
        nextRole: 'STAF_TU',
        nextIsActive: true,
      })
    ).not.toThrow();
  });
});

describe('Settings & Admin API Route Handlers', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockDbUpdate.mockReset();
    mockDbDelete.mockReset();
    mockDbTransaction.mockReset();
  });

  describe('GET & PATCH /api/settings', () => {
    it('enforces ADMIN role (401/403) and never leaks encrypted Google Drive tokens', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: unauthorizedResponse(),
      });
      const unauthRes = await getSettingsRoute();
      expect(unauthRes.status).toBe(401);

      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const forbiddenRes = await getSettingsRoute();
      expect(forbiddenRes.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith(['ADMIN']);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const now = new Date('2026-12-18T10:00:00.000Z');
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([
              {
                id: 'default',
                maxUploadSizeMb: 30,
                aiDatePrompt: 'Custom prompt',
                aiEnabled: false,
                autoBackupEnabled: true,
                backupFrequency: 'WEEKLY',
                backupTime: '03:30',
                gdriveConnected: true,
                gdriveAccountEmail: 'arsip@instansi.go.id',
                gdriveRootFolder: '/e-Arsip',
                gdriveRefreshTokenEnc: 'SECRET_REFRESH_TOKEN',
                gdriveAccessTokenEnc: 'SECRET_ACCESS_TOKEN',
                gdriveTokenExpiresAt: now,
                gdriveQuotaUsedBytes: 1024,
                gdriveQuotaTotalBytes: 2048,
                gdriveLastSyncedAt: now,
                updatedAt: now,
              },
            ]),
          }),
        }),
      });

      const okRes = await getSettingsRoute();
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.settings).toEqual({
        id: 'default',
        maxUploadSizeMb: 30,
        aiDatePrompt: 'Custom prompt',
        defaultAiDatePrompt: DEFAULT_AI_DATE_PROMPT,
        aiEnabled: false,
        autoBackupEnabled: true,
        backupFrequency: 'WEEKLY',
        backupTime: '03:30',
        gdriveConnected: true,
        gdriveAccountEmail: 'arsip@instansi.go.id',
        gdriveRootFolder: '/e-Arsip',
        gdriveTokenExpiresAt: now.toISOString(),
        gdriveQuotaUsedBytes: 1024,
        gdriveQuotaTotalBytes: 2048,
        gdriveLastSyncedAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      expect(body.settings).not.toHaveProperty('gdriveRefreshTokenEnc');
      expect(body.settings).not.toHaveProperty('gdriveAccessTokenEnc');
      expect(JSON.stringify(body)).not.toContain('SECRET_REFRESH_TOKEN');
      expect(JSON.stringify(body)).not.toContain('SECRET_ACCESS_TOKEN');
    });

    it('PATCH /api/settings validates payload, upserts default row, logs SETTINGS_UPDATED in tx, and omits tokens', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const forbiddenRes = await patchSettingsRoute(
        makeJsonRequest('http://localhost:3000/api/settings', 'PATCH', {
          maxUploadSizeMb: 40,
        })
      );
      expect(forbiddenRes.status).toBe(403);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const badRes = await patchSettingsRoute(
        makeJsonRequest('http://localhost:3000/api/settings', 'PATCH', {
          maxUploadSizeMb: 200,
        })
      );
      expect(badRes.status).toBe(400);

      const now = new Date('2026-12-18T11:00:00.000Z');
      const returning = vi.fn().mockResolvedValue([
        {
          id: 'default',
          maxUploadSizeMb: 40,
          aiDatePrompt: 'Prompt baru',
          aiEnabled: false,
          autoBackupEnabled: false,
          backupFrequency: 'MONTHLY',
          backupTime: '04:15',
          gdriveConnected: false,
          gdriveAccountEmail: null,
          gdriveRootFolder: '/e-Arsip',
          gdriveTokenExpiresAt: null,
          gdriveQuotaUsedBytes: null,
          gdriveQuotaTotalBytes: null,
          gdriveLastSyncedAt: null,
          updatedAt: now,
        },
      ]);
      const onConflictDoUpdate = vi.fn().mockReturnValue({ returning });
      const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
      const tx = {
        insert: vi.fn().mockReturnValue({ values }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx)
      );
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });

      const okRes = await patchSettingsRoute(
        makeJsonRequest('http://localhost:3000/api/settings', 'PATCH', {
          maxUploadSizeMb: 40,
          aiDatePrompt: '  Prompt baru  ',
          autoBackupEnabled: false,
          backupFrequency: 'MONTHLY',
          backupTime: '04:15',
        })
      );

      expect(okRes.status).toBe(200);
      const okBody = await okRes.json();
      expect(okBody.settings.maxUploadSizeMb).toBe(40);
      expect(okBody.settings.aiDatePrompt).toBe('Prompt baru');
      expect(okBody.settings.defaultAiDatePrompt).toBe(DEFAULT_AI_DATE_PROMPT);
      expect(okBody.settings).not.toHaveProperty('gdriveRefreshTokenEnc');
      expect(okBody.settings).not.toHaveProperty('gdriveAccessTokenEnc');

      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'SETTINGS_UPDATED',
          entityType: 'system_setting',
          entityId: 'default',
        }),
        tx
      );
    });
  });

  describe('POST /api/settings/ai-test', () => {
    it('enforces ADMIN role and returns 501 COMING_SOON stub', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const forbiddenRes = await postAiTestRoute();
      expect(forbiddenRes.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN']);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const res = await postAiTestRoute();
      expect(res.status).toBe(501);
      expect(await res.json()).toEqual({
        status: 'COMING_SOON',
        message: 'Fitur AI Pembaca Tanggal Surat segera aktif pada versi V1',
      });
    });
  });

  describe('/api/admin/departments and /api/admin/departments/[id]', () => {
    it('GET allows any authenticated role and returns userCount + dispositionCount', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              groupBy: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Kepegawaian',
                    picName: 'Siti Rahma',
                    userCount: 2,
                    dispositionCount: 4,
                  },
                ]),
              }),
            }),
          }),
        }),
      });

      const res = await getDepartmentsRoute();
      expect(res.status).toBe(200);
      expect(mockRequireApiSession).toHaveBeenCalledWith();
      expect(await res.json()).toEqual({
        departments: [
          {
            id: DEPT_ID,
            name: 'Bagian Kepegawaian',
            picName: 'Siti Rahma',
            userCount: 2,
            dispositionCount: 4,
          },
        ],
      });
    });

    it('POST creates department with case-insensitive uniqueness and logs DEPARTMENT_CREATED in tx', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const forbiddenRes = await postDepartmentRoute(
        makeJsonRequest('http://localhost:3000/api/admin/departments', 'POST', {
          name: 'Bagian Hukum',
          picName: 'Budi',
        })
      );
      expect(forbiddenRes.status).toBe(403);

      // Duplicate case-insensitive name -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const dupTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ id: DEPT_ID }]),
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof dupTx) => Promise<unknown>) =>
          callback(dupTx)
      );

      const dupRes = await postDepartmentRoute(
        makeJsonRequest('http://localhost:3000/api/admin/departments', 'POST', {
          name: '  bagian kepegawaian ',
          picName: 'Siti Rahma',
        })
      );
      expect(dupRes.status).toBe(409);
      expect(await dupRes.json()).toEqual({ error: 'Nama bagian sudah ada' });

      // Valid creation -> 201
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const createdId = '88888888-8888-4888-8888-888888888888';
      const returning = vi.fn().mockResolvedValue([
        {
          id: createdId,
          name: 'Bagian Hukum',
          picName: 'Rudi Hartono',
        },
      ]);
      const createTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn().mockReturnValue({ returning }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof createTx) => Promise<unknown>) =>
          callback(createTx)
      );

      const okRes = await postDepartmentRoute(
        makeJsonRequest('http://localhost:3000/api/admin/departments', 'POST', {
          name: 'Bagian Hukum',
          picName: 'Rudi Hartono',
        })
      );
      expect(okRes.status).toBe(201);
      expect(await okRes.json()).toEqual({
        department: {
          id: createdId,
          name: 'Bagian Hukum',
          picName: 'Rudi Hartono',
          userCount: 0,
          dispositionCount: 0,
        },
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'DEPARTMENT_CREATED',
          entityType: 'department',
          entityId: createdId,
        }),
        createTx
      );
    });

    it('PATCH /api/admin/departments/[id] validates UUID and updates department', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const badUuidRes = await patchDepartmentRoute(
        makeJsonRequest(
          'http://localhost:3000/api/admin/departments/not-a-uuid',
          'PATCH',
          { name: 'Baru' }
        ),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );
      expect(badUuidRes.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const tx = {
        select: vi
          .fn()
          // 1: existing department
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Kepegawaian',
                    picName: 'Siti Rahma',
                  },
                ]),
              }),
            }),
          })
          // 2: duplicate name check
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          })
          // 3: userCount
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 1 }]),
            }),
          })
          // 4: dispositionCount
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 3 }]),
            }),
          }),
        update: vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: DEPT_ID,
                  name: 'Bagian SDM',
                  picName: 'Siti Rahma',
                },
              ]),
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof tx) => Promise<unknown>) => callback(tx)
      );

      const okRes = await patchDepartmentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/departments/${DEPT_ID}`,
          'PATCH',
          { name: 'Bagian SDM' }
        ),
        { params: Promise.resolve({ id: DEPT_ID }) }
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({
        department: {
          id: DEPT_ID,
          name: 'Bagian SDM',
          picName: 'Siti Rahma',
          userCount: 1,
          dispositionCount: 3,
        },
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'DEPARTMENT_UPDATED',
          entityType: 'department',
          entityId: DEPT_ID,
        }),
        tx
      );
    });

    it('DELETE /api/admin/departments/[id] returns 409 when referenced by users or disposition_recipients, and 200 otherwise', async () => {
      // Referenced by users -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const refUsersTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Kepegawaian',
                    picName: 'Siti Rahma',
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: TARGET_USER_ID }]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof refUsersTx) => Promise<unknown>) =>
          callback(refUsersTx)
      );

      const userRefRes = await deleteDepartmentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/departments/${DEPT_ID}`,
          'DELETE'
        ),
        { params: Promise.resolve({ id: DEPT_ID }) }
      );
      expect(userRefRes.status).toBe(409);
      expect(await userRefRes.json()).toEqual({
        error:
          'Bagian tidak dapat dihapus karena masih digunakan oleh pengguna atau disposisi',
      });

      // Referenced by disposition_recipients -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const refDispTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Kepegawaian',
                    picName: 'Siti Rahma',
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: 'disp-rec-1' }]),
              }),
            }),
          }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof refDispTx) => Promise<unknown>) =>
          callback(refDispTx)
      );

      const dispRefRes = await deleteDepartmentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/departments/${DEPT_ID}`,
          'DELETE'
        ),
        { params: Promise.resolve({ id: DEPT_ID }) }
      );
      expect(dispRefRes.status).toBe(409);
      expect(await dispRefRes.json()).toEqual({
        error:
          'Bagian tidak dapat dihapus karena masih digunakan oleh pengguna atau disposisi',
      });

      // Unreferenced -> 200 and logs DEPARTMENT_DELETED
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const deleteTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Arsip Lama',
                    picName: 'Budi',
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        delete: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ id: DEPT_ID }]),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof deleteTx) => Promise<unknown>) =>
          callback(deleteTx)
      );

      const okRes = await deleteDepartmentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/departments/${DEPT_ID}`,
          'DELETE'
        ),
        { params: Promise.resolve({ id: DEPT_ID }) }
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({ ok: true, id: DEPT_ID });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'DEPARTMENT_DELETED',
          entityType: 'department',
          entityId: DEPT_ID,
        }),
        deleteTx
      );

      // DB foreign key violation 23503 -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const fkErrorTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_ID,
                    name: 'Bagian Arsip Lama',
                    picName: 'Budi',
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        delete: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockRejectedValue({
              cause: { code: '23503' },
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof fkErrorTx) => Promise<unknown>) =>
          callback(fkErrorTx)
      );

      const fkRes = await deleteDepartmentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/departments/${DEPT_ID}`,
          'DELETE'
        ),
        { params: Promise.resolve({ id: DEPT_ID }) }
      );
      expect(fkRes.status).toBe(409);
      expect(await fkRes.json()).toEqual({
        error:
          'Bagian tidak dapat dihapus karena masih digunakan oleh pengguna atau disposisi',
      });
    });
  });

  describe('/api/admin/users and /api/admin/users/[id]', () => {
    it('GET /api/admin/users enforces ADMIN role and omits passwordHash', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const forbiddenRes = await getUsersRoute();
      expect(forbiddenRes.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN']);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const now = new Date('2026-12-18T10:00:00.000Z');
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            orderBy: vi.fn().mockResolvedValue([
              {
                id: BAGIAN_USER.id,
                fullName: BAGIAN_USER.fullName,
                email: BAGIAN_USER.email,
                jobTitle: BAGIAN_USER.jobTitle,
                role: 'BAGIAN',
                departmentId: DEPT_ID,
                departmentName: 'Bagian Kepegawaian',
                isActive: true,
                passwordHash: '$2b$10$SHOULD_NEVER_LEAK',
                createdAt: now,
                updatedAt: now,
              },
            ]),
          }),
        }),
      });

      const okRes = await getUsersRoute();
      expect(okRes.status).toBe(200);
      const body = await okRes.json();
      expect(body.users).toEqual([
        {
          id: BAGIAN_USER.id,
          fullName: BAGIAN_USER.fullName,
          email: BAGIAN_USER.email,
          jobTitle: BAGIAN_USER.jobTitle,
          role: 'BAGIAN',
          departmentId: DEPT_ID,
          departmentName: 'Bagian Kepegawaian',
          isActive: true,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ]);
      expect(body.users[0]).not.toHaveProperty('passwordHash');
      expect(JSON.stringify(body)).not.toContain('SHOULD_NEVER_LEAK');
    });

    it('POST /api/admin/users requires departmentId for BAGIAN, enforces unique email, hashes password with bcryptjs cost 10, and omits passwordHash', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const missingDeptRes = await postUserRoute(
        makeJsonRequest('http://localhost:3000/api/admin/users', 'POST', {
          fullName: 'User Bagian',
          email: 'bagian2@instansi.go.id',
          password: 'Password123!',
          jobTitle: 'Staf Bagian',
          role: 'BAGIAN',
        })
      );
      expect(missingDeptRes.status).toBe(400);

      // Duplicate email -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const dupTx = {
        select: vi.fn().mockReturnValue({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ id: TARGET_USER_ID }]),
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof dupTx) => Promise<unknown>) =>
          callback(dupTx)
      );

      const dupRes = await postUserRoute(
        makeJsonRequest('http://localhost:3000/api/admin/users', 'POST', {
          fullName: 'User Baru',
          email: '  ADMIN@instansi.go.id  ',
          password: 'Password123!',
          jobTitle: 'Staf TU',
          role: 'STAF_TU',
        })
      );
      expect(dupRes.status).toBe(409);
      expect(await dupRes.json()).toEqual({ error: 'Email sudah terdaftar' });

      // Valid creation -> 201
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const now = new Date('2026-12-18T10:00:00.000Z');
      let capturedInsertValues: Record<string, unknown> | undefined;
      const insertReturning = vi.fn().mockResolvedValue([
        {
          id: TARGET_USER_ID,
          fullName: 'Dewi Lestari',
          email: 'dewi.kepegawaian@instansi.go.id',
          jobTitle: 'Analis Kepegawaian',
          role: 'BAGIAN',
          departmentId: DEPT_ID,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      ]);
      const createTx = {
        select: vi
          .fn()
          // 1: email uniqueness
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          })
          // 2: department lookup
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  { id: DEPT_ID, name: 'Bagian Kepegawaian' },
                ]),
              }),
            }),
          }),
        insert: vi.fn().mockReturnValue({
          values: vi.fn((vals: Record<string, unknown>) => {
            capturedInsertValues = vals;
            return { returning: insertReturning };
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof createTx) => Promise<unknown>) =>
          callback(createTx)
      );

      const okRes = await postUserRoute(
        makeJsonRequest('http://localhost:3000/api/admin/users', 'POST', {
          fullName: 'Dewi Lestari',
          email: '  Dewi.Kepegawaian@Instansi.GO.ID ',
          password: 'Password123!',
          jobTitle: 'Analis Kepegawaian',
          role: 'BAGIAN',
          departmentId: DEPT_ID,
        })
      );

      expect(okRes.status).toBe(201);
      const okBody = await okRes.json();
      expect(okBody.user).toEqual({
        id: TARGET_USER_ID,
        fullName: 'Dewi Lestari',
        email: 'dewi.kepegawaian@instansi.go.id',
        jobTitle: 'Analis Kepegawaian',
        role: 'BAGIAN',
        departmentId: DEPT_ID,
        departmentName: 'Bagian Kepegawaian',
        isActive: true,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      expect(okBody.user).not.toHaveProperty('passwordHash');
      expect(capturedInsertValues?.email).toBe('dewi.kepegawaian@instansi.go.id');
      expect(typeof capturedInsertValues?.passwordHash).toBe('string');
      expect(
        await bcrypt.compare(
          'Password123!',
          capturedInsertValues?.passwordHash as string
        )
      ).toBe(true);
      expect(bcrypt.getRounds(capturedInsertValues?.passwordHash as string)).toBe(
        10
      );
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'USER_CREATED',
          entityType: 'user',
          entityId: TARGET_USER_ID,
        }),
        createTx
      );
    });

    it('PATCH /api/admin/users/[id] enforces last-admin guard (400) and revokes sessions on deactivation or password reset', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const badIdRes = await patchUserRoute(
        makeJsonRequest(
          'http://localhost:3000/api/admin/users/bad-uuid',
          'PATCH',
          { fullName: 'Test' }
        ),
        { params: Promise.resolve({ id: 'bad-uuid' }) }
      );
      expect(badIdRes.status).toBe(400);

      // Sole active admin demotion -> 400
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const soleAdminTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: ADMIN_USER.id,
                    fullName: ADMIN_USER.fullName,
                    email: ADMIN_USER.email,
                    jobTitle: ADMIN_USER.jobTitle,
                    role: 'ADMIN',
                    departmentId: null,
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                for: vi.fn().mockResolvedValue([{ id: ADMIN_USER.id }]),
              }),
            }),
          }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof soleAdminTx) => Promise<unknown>) =>
          callback(soleAdminTx)
      );

      const lastAdminRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${ADMIN_USER.id}`,
          'PATCH',
          { role: 'STAF_TU' }
        ),
        { params: Promise.resolve({ id: ADMIN_USER.id }) }
      );
      expect(lastAdminRes.status).toBe(400);
      expect(await lastAdminRes.json()).toEqual({
        error: 'Minimal harus ada satu Administrator aktif',
      });

      // Deactivating + resetting password on non-last user revokes sessions inside tx
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const now = new Date('2026-12-18T12:00:00.000Z');
      const deleteSessionWhere = vi.fn().mockResolvedValue(undefined);
      let capturedUpdateSet: Record<string, unknown> | undefined;
      const updateTx = {
        select: vi
          .fn()
          // 1: target user
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: SECOND_ADMIN_ID,
                    fullName: 'Admin Kedua',
                    email: 'admin2@instansi.go.id',
                    jobTitle: 'Admin IT',
                    role: 'ADMIN',
                    departmentId: null,
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          // 2: active admins lock (2 active admins exist)
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                for: vi
                  .fn()
                  .mockResolvedValue([
                    { id: ADMIN_USER.id },
                    { id: SECOND_ADMIN_ID },
                  ]),
              }),
            }),
          }),
        update: vi.fn().mockReturnValue({
          set: vi.fn((vals: Record<string, unknown>) => {
            capturedUpdateSet = vals;
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: SECOND_ADMIN_ID,
                    fullName: 'Admin Kedua',
                    email: 'admin2@instansi.go.id',
                    jobTitle: 'Staf Arsip',
                    role: 'STAF_TU',
                    departmentId: null,
                    isActive: false,
                    createdAt: now,
                    updatedAt: now,
                  },
                ]),
              }),
            };
          }),
        }),
        delete: vi.fn().mockReturnValue({
          where: deleteSessionWhere,
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof updateTx) => Promise<unknown>) =>
          callback(updateTx)
      );

      const okUpdateRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${SECOND_ADMIN_ID}`,
          'PATCH',
          {
            role: 'STAF_TU',
            jobTitle: 'Staf Arsip',
            isActive: false,
            password: 'NewPassword99!',
          }
        ),
        { params: Promise.resolve({ id: SECOND_ADMIN_ID }) }
      );
      expect(okUpdateRes.status).toBe(200);
      const okUpdateBody = await okUpdateRes.json();
      expect(okUpdateBody.user).toEqual({
        id: SECOND_ADMIN_ID,
        fullName: 'Admin Kedua',
        email: 'admin2@instansi.go.id',
        jobTitle: 'Staf Arsip',
        role: 'STAF_TU',
        departmentId: null,
        departmentName: null,
        isActive: false,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      expect(okUpdateBody.user).not.toHaveProperty('passwordHash');
      expect(
        await bcrypt.compare(
          'NewPassword99!',
          capturedUpdateSet?.passwordHash as string
        )
      ).toBe(true);
      expect(updateTx.delete).toHaveBeenCalledTimes(1);
      expect(deleteSessionWhere).toHaveBeenCalledTimes(1);
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'USER_UPDATED',
          entityType: 'user',
          entityId: SECOND_ADMIN_ID,
        }),
        updateTx
      );
    });

    it('PATCH /api/admin/users/[id] blocks deactivating sole active admin, rejects BAGIAN without departmentId, and handles 404/409', async () => {
      // 404 when user missing
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const missingTx = {
        select: vi.fn().mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof missingTx) => Promise<unknown>) =>
          callback(missingTx)
      );

      const missingRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${TARGET_USER_ID}`,
          'PATCH',
          { fullName: 'Tidak Ada' }
        ),
        { params: Promise.resolve({ id: TARGET_USER_ID }) }
      );
      expect(missingRes.status).toBe(404);

      // Deactivating sole active admin -> 400
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const deactivateLastAdminTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: ADMIN_USER.id,
                    fullName: ADMIN_USER.fullName,
                    email: ADMIN_USER.email,
                    jobTitle: ADMIN_USER.jobTitle,
                    role: 'ADMIN',
                    departmentId: null,
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                for: vi.fn().mockResolvedValue([{ id: ADMIN_USER.id }]),
              }),
            }),
          }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof deactivateLastAdminTx) => Promise<unknown>) =>
          callback(deactivateLastAdminTx)
      );

      const deactivateRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${ADMIN_USER.id}`,
          'PATCH',
          { isActive: false }
        ),
        { params: Promise.resolve({ id: ADMIN_USER.id }) }
      );
      expect(deactivateRes.status).toBe(400);
      expect(await deactivateRes.json()).toEqual({
        error: 'Minimal harus ada satu Administrator aktif',
      });

      // Promoting to BAGIAN without departmentId -> 400
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const bagianNoDeptTx = {
        select: vi.fn().mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  id: TARGET_USER_ID,
                  fullName: 'Rina Setiawati',
                  email: 'rina.tu@instansi.go.id',
                  jobTitle: 'Staf TU',
                  role: 'STAF_TU',
                  departmentId: null,
                  isActive: true,
                },
              ]),
            }),
          }),
        }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof bagianNoDeptTx) => Promise<unknown>) =>
          callback(bagianNoDeptTx)
      );

      const noDeptRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${TARGET_USER_ID}`,
          'PATCH',
          { role: 'BAGIAN' }
        ),
        { params: Promise.resolve({ id: TARGET_USER_ID }) }
      );
      expect(noDeptRes.status).toBe(400);
      expect(await noDeptRes.json()).toEqual({
        error: 'Bagian wajib dipilih untuk peran BAGIAN',
      });

      // Email conflict -> 409
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const emailConflictTx = {
        select: vi
          .fn()
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: TARGET_USER_ID,
                    fullName: 'Rina Setiawati',
                    email: 'rina.tu@instansi.go.id',
                    jobTitle: 'Staf TU',
                    role: 'STAF_TU',
                    departmentId: null,
                    isActive: true,
                  },
                ]),
              }),
            }),
          })
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: ADMIN_USER.id }]),
              }),
            }),
          }),
      };
      mockDbTransaction.mockImplementationOnce(
        async (callback: (trx: typeof emailConflictTx) => Promise<unknown>) =>
          callback(emailConflictTx)
      );

      const emailConflictRes = await patchUserRoute(
        makeJsonRequest(
          `http://localhost:3000/api/admin/users/${TARGET_USER_ID}`,
          'PATCH',
          { email: 'admin@instansi.go.id' }
        ),
        { params: Promise.resolve({ id: TARGET_USER_ID }) }
      );
      expect(emailConflictRes.status).toBe(409);
      expect(await emailConflictRes.json()).toEqual({
        error: 'Email sudah terdaftar',
      });
    });
  });
});
