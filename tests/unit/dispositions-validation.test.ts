import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SQL } from 'drizzle-orm';
import { SQLiteSyncDialect } from 'drizzle-orm/sqlite-core';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockDbUpdate = vi.fn();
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
    transaction: (...args: unknown[]) => mockDbTransaction(...args),
  },
}));

import {
  createDispositionSchema,
  getJakartaTodayIso,
  isValidStatusTransition,
  updateDispositionStatusSchema,
  validateDispositionInput,
} from '@/lib/dispositions/validation';
import {
  getUnreadDispositionCount,
  listRecentActionableDispositions,
} from '@/lib/dispositions/service';
import { notifyAdminsBackupFailed } from '@/lib/notifications/service';
import {
  GET as listDispositionsGet,
  POST as createDispositionPost,
} from '@/app/api/dispositions/route';
import {
  GET as getDispositionDetailRoute,
  PATCH as patchDispositionRoute,
} from '@/app/api/dispositions/[recipientId]/route';
import { GET as listNotificationsGet } from '@/app/api/notifications/route';
import {
  PATCH as markNotificationReadPatch,
  POST as markNotificationReadPost,
} from '@/app/api/notifications/[id]/read/route';
import { POST as markAllNotificationsReadPost } from '@/app/api/notifications/read-all/route';
import { GET as listDepartmentsGet } from '@/app/api/admin/departments/route';

const dialect = new SQLiteSyncDialect();

const ADMIN_USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  fullName: 'Administrator Sistem',
  email: 'admin@instansi.go.id',
  jobTitle: 'Administrator Sistem',
  role: 'ADMIN',
  departmentId: null,
};

const PIMPINAN_USER: SessionUser = {
  id: '33333333-3333-4333-8333-333333333333',
  fullName: 'Drs. Ahmad Fauzi',
  email: 'pimpinan@instansi.go.id',
  jobTitle: 'Kepala Kantor',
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

const BAGIAN_KEUANGAN_USER: SessionUser = {
  id: '66666666-6666-4666-8666-666666666666',
  fullName: 'Dedi Pratama',
  email: 'keuangan@instansi.go.id',
  jobTitle: 'Kepala Bagian Keuangan',
  role: 'BAGIAN',
  departmentId: '77777777-7777-4777-8777-777777777777',
};

const LETTER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DISPOSITION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const RECIPIENT_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DEPT_KEPEGAWAIAN_ID = '55555555-5555-4555-8555-555555555555';
const DEPT_KEUANGAN_ID = '77777777-7777-4777-8777-777777777777';
const NOTIFICATION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const BACKUP_JOB_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const FILE_ASSET_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const CATEGORY_ID = '12121212-1212-4121-8121-121212121212';

function makeJsonRequest(
  url: string,
  method: 'POST' | 'PATCH',
  body: unknown
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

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

describe('validateDispositionInput', () => {
  it('enforces 200-char max instruction and non-empty recipients (AC-012.2, AC-012.3)', () => {
    expect(
      validateDispositionInput({
        letterId: '00000000-0000-4000-8000-000000000001',
        recipientDepartmentIds: [],
        instruction: 'Tindak lanjuti',
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);

    expect(
      validateDispositionInput({
        letterId: '00000000-0000-4000-8000-000000000001',
        recipientDepartmentIds: ['00000000-0000-4000-8000-000000000002'],
        instruction: 'a'.repeat(201),
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);
  });

  it('rejects dueDate earlier than today (Review Focus #3)', () => {
    const res = validateDispositionInput({
      letterId: '00000000-0000-4000-8000-000000000001',
      recipientDepartmentIds: ['00000000-0000-4000-8000-000000000002'],
      instruction: 'Segera koordinasikan',
      dueDate: '2026-12-16',
      todayIso: '2026-12-17',
    });
    expect(res.ok).toBe(false);
  });

  it('validates UUIDs, ALL sentinel, calendar dates, whitespace trimming, and Jakarta default date', () => {
    expect(
      validateDispositionInput({
        letterId: 'invalid-uuid',
        recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
        instruction: 'Tindak lanjuti',
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);

    expect(
      validateDispositionInput({
        letterId: LETTER_ID,
        recipientDepartmentIds: ['ALL', DEPT_KEPEGAWAIAN_ID],
        instruction: 'Tindak lanjuti',
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);

    expect(
      validateDispositionInput({
        letterId: LETTER_ID,
        recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
        instruction: '   ',
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);

    expect(
      validateDispositionInput({
        letterId: LETTER_ID,
        recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
        instruction: 'Tindak lanjuti',
        dueDate: '2026-02-30',
        todayIso: '2026-02-01',
      }).ok
    ).toBe(false);

    const validAll = validateDispositionInput({
      letterId: LETTER_ID,
      recipientDepartmentIds: ['ALL'],
      instruction: `  ${'x'.repeat(200)}  `,
      dueDate: '2026-12-17',
      todayIso: '2026-12-17',
    });
    expect(validAll).toEqual({
      ok: true,
      data: {
        letterId: LETTER_ID,
        recipientDepartmentIds: ['ALL'],
        instruction: 'x'.repeat(200),
        dueDate: '2026-12-17',
      },
    });

    const deduped = validateDispositionInput({
      letterId: LETTER_ID.toUpperCase(),
      recipientDepartmentIds: [
        DEPT_KEPEGAWAIAN_ID.toUpperCase(),
        DEPT_KEPEGAWAIAN_ID,
      ],
      instruction: 'Pelajari',
      dueDate: '',
      todayIso: '2026-12-17',
    });
    expect(deduped).toEqual({
      ok: true,
      data: {
        letterId: LETTER_ID,
        recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
        instruction: 'Pelajari',
        dueDate: null,
      },
    });

    // 2026-12-17T18:00:00Z is 2026-12-18 01:00 WIB in Asia/Jakarta
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-17T18:00:00.000Z'));
    try {
      expect(getJakartaTodayIso()).toBe('2026-12-18');
      expect(
        createDispositionSchema.safeParse({
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
          instruction: 'Hadiri',
          dueDate: '2026-12-17',
        }).success
      ).toBe(false);
      expect(
        createDispositionSchema.safeParse({
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
          instruction: 'Hadiri',
          dueDate: '2026-12-18',
        }).success
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('isValidStatusTransition & updateDispositionStatusSchema', () => {
  it('allows progression and reopening if needed, rejecting unknown states', () => {
    expect(isValidStatusTransition('BELUM_DIBACA', 'DIPROSES')).toBe(true);
    expect(isValidStatusTransition('DIPROSES', 'SELESAI')).toBe(true);
    expect(isValidStatusTransition('BELUM_DIBACA', 'SELESAI')).toBe(true);
    expect(isValidStatusTransition('SELESAI', 'DIPROSES')).toBe(true);
    expect(isValidStatusTransition('SELESAI', 'BELUM_DIBACA')).toBe(true);
    expect(isValidStatusTransition('DIPROSES', 'DIPROSES')).toBe(true);
    expect(
      isValidStatusTransition('BELUM_DIBACA', 'UNKNOWN' as 'BELUM_DIBACA')
    ).toBe(false);
    expect(
      isValidStatusTransition('INVALID' as 'BELUM_DIBACA', 'DIPROSES')
    ).toBe(false);
  });

  it('validates updateDispositionStatusSchema note length and expectedVersion >= 1', () => {
    expect(
      updateDispositionStatusSchema.safeParse({
        status: 'DIPROSES',
        followUpNote: 'a'.repeat(1001),
        expectedVersion: 1,
      }).success
    ).toBe(false);

    expect(
      updateDispositionStatusSchema.safeParse({
        status: 'DIPROSES',
        expectedVersion: 0,
      }).success
    ).toBe(false);

    expect(
      updateDispositionStatusSchema.safeParse({
        status: 'DIPROSES',
        expectedVersion: 1.5,
      }).success
    ).toBe(false);

    const parsed = updateDispositionStatusSchema.safeParse({
      status: 'SELESAI',
      followUpNote: '  Sudah ditindaklanjuti  ',
      expectedVersion: 2,
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        status: 'SELESAI',
        followUpNote: 'Sudah ditindaklanjuti',
        expectedVersion: 2,
      });
    }
  });
});

describe('Dispositions & Notifications Routes + Services', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockDbUpdate.mockReset();
    mockDbTransaction.mockReset();
  });

  describe('POST /api/dispositions', () => {
    it('returns 403 when BAGIAN tries to create a disposition', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });

      const res = await createDispositionPost(
        makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
          instruction: 'Tindak lanjuti',
        })
      );

      expect(res.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith([
        'ADMIN',
        'STAF_TU',
        'PIMPINAN',
      ]);
      expect(mockDbTransaction).not.toHaveBeenCalled();
    });

    it('returns 400 when attempting to create disposition on Surat Keluar (Review Focus #2)', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });

      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([
              {
                id: LETTER_ID,
                letterType: 'KELUAR',
                letterNumber: '045/SK/XII/2026',
                title: 'Surat Keluar Pengawasan',
              },
            ]),
          }),
        }),
      });
      const txInsert = vi.fn();

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelect, insert: txInsert, update: vi.fn() })
      );

      const res = await createDispositionPost(
        makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
          instruction: 'Tindak lanjuti',
        })
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'Disposisi hanya dapat dibuat untuk Surat Masuk aktif',
      });
      expect(txInsert).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('returns 404 when target letter does not exist or is soft-deleted', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });

      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelect, insert: vi.fn(), update: vi.fn() })
      );

      const res = await createDispositionPost(
        makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID],
          instruction: 'Tindak lanjuti',
        })
      );

      expect(res.status).toBe(404);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('expands ALL departments, creates N recipients, notifies active users, and logs DISPOSITION_SENT in tx', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });

      const now = new Date('2026-12-18T02:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      try {
        const txSelect = vi
          .fn()
          // 1: letter lookup
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    letterType: 'MASUK',
                    letterNumber: '112/SM/XII/2026',
                    title: 'Undangan Rapat Koordinasi',
                  },
                ]),
              }),
            }),
          })
          // 2: ALL departments lookup
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockResolvedValue([
                {
                  id: DEPT_KEPEGAWAIAN_ID,
                  name: 'Bagian Kepegawaian',
                  picName: 'Siti Rahma',
                },
                {
                  id: DEPT_KEUANGAN_ID,
                  name: 'Bagian Keuangan',
                  picName: 'Dedi Pratama',
                },
              ]),
            }),
          })
          // 3: active users in target departments
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  id: BAGIAN_USER.id,
                  departmentId: DEPT_KEPEGAWAIAN_ID,
                },
                {
                  id: BAGIAN_KEUANGAN_USER.id,
                  departmentId: DEPT_KEUANGAN_ID,
                },
              ]),
            }),
          });

        const insertedNotificationValues: unknown[] = [];
        const txInsert = vi
          .fn()
          // 1: dispositions
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: DISPOSITION_ID,
                  letterId: LETTER_ID,
                  senderUserId: PIMPINAN_USER.id,
                  instruction: 'Tindak lanjuti segera',
                  dueDate: '2026-12-20',
                  createdAt: now,
                },
              ]),
            }),
          })
          // 2: disposition_recipients
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: RECIPIENT_ID,
                  dispositionId: DISPOSITION_ID,
                  departmentId: DEPT_KEPEGAWAIAN_ID,
                  status: 'BELUM_DIBACA',
                  followUpNote: null,
                  version: 1,
                  readAt: null,
                  completedAt: null,
                  updatedBy: null,
                  updatedAt: now,
                },
                {
                  id: '99999999-9999-4999-8999-999999999999',
                  dispositionId: DISPOSITION_ID,
                  departmentId: DEPT_KEUANGAN_ID,
                  status: 'BELUM_DIBACA',
                  followUpNote: null,
                  version: 1,
                  readAt: null,
                  completedAt: null,
                  updatedBy: null,
                  updatedAt: now,
                },
              ]),
            }),
          })
          // 3: notifications
          .mockImplementationOnce(() => ({
            values: vi.fn((vals: unknown) => {
              insertedNotificationValues.push(vals);
              return Promise.resolve(undefined);
            }),
          }));

        const tx = { select: txSelect, insert: txInsert, update: vi.fn() };
        mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

        const res = await createDispositionPost(
          makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
            letterId: LETTER_ID,
            recipientDepartmentIds: ['ALL'],
            instruction: 'Tindak lanjuti segera',
            dueDate: '2026-12-20',
          })
        );

        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.disposition.id).toBe(DISPOSITION_ID);
        expect(body.recipients).toHaveLength(2);
        expect(insertedNotificationValues).toHaveLength(1);
        expect(insertedNotificationValues[0]).toEqual([
          expect.objectContaining({
            userId: BAGIAN_USER.id,
            type: 'DISPOSITION_NEW',
            referenceType: 'disposition_recipient',
            referenceId: RECIPIENT_ID,
            isRead: false,
          }),
          expect.objectContaining({
            userId: BAGIAN_KEUANGAN_USER.id,
            type: 'DISPOSITION_NEW',
            referenceType: 'disposition_recipient',
            referenceId: '99999999-9999-4999-8999-999999999999',
            isRead: false,
          }),
        ]);
        expect(mockRecordAuditLog).toHaveBeenCalledWith(
          expect.objectContaining({
            actorUserId: PIMPINAN_USER.id,
            action: 'DISPOSITION_SENT',
            entityType: 'disposition',
            entityId: DISPOSITION_ID,
          }),
          tx
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('returns 400 when a supplied recipientDepartmentId does not exist in departments', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });

      const txSelect = vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([
                {
                  id: LETTER_ID,
                  letterType: 'MASUK',
                  letterNumber: '112/SM/XII/2026',
                  title: 'Undangan Rapat',
                },
              ]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                id: DEPT_KEPEGAWAIAN_ID,
                name: 'Bagian Kepegawaian',
                picName: 'Siti Rahma',
              },
            ]),
          }),
        });
      const txInsert = vi.fn();

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelect, insert: txInsert, update: vi.fn() })
      );

      const res = await createDispositionPost(
        makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
          letterId: LETTER_ID,
          recipientDepartmentIds: [DEPT_KEPEGAWAIAN_ID, DEPT_KEUANGAN_ID],
          instruction: 'Koordinasikan',
        })
      );

      expect(res.status).toBe(400);
      expect(txInsert).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('normalizes uppercase and mixed-case duplicate UUIDs to lowercase and succeeds in createDisposition', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });

      const now = new Date('2026-12-18T02:30:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      try {
        const txSelect = vi
          .fn()
          // 1: letter lookup (DB returns canonical lowercase UUID)
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    letterType: 'MASUK',
                    letterNumber: '112/SM/XII/2026',
                    title: 'Undangan Rapat Koordinasi',
                  },
                ]),
              }),
            }),
          })
          // 2: explicit departments lookup (DB returns canonical lowercase UUID)
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  id: DEPT_KEPEGAWAIAN_ID,
                  name: 'Bagian Kepegawaian',
                  picName: 'Siti Rahma',
                },
              ]),
            }),
          })
          // 3: active users in target department
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([
                {
                  id: BAGIAN_USER.id,
                  departmentId: DEPT_KEPEGAWAIAN_ID,
                },
              ]),
            }),
          });

        const txInsert = vi
          .fn()
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: DISPOSITION_ID,
                  letterId: LETTER_ID,
                  senderUserId: PIMPINAN_USER.id,
                  instruction: 'Tindak lanjuti',
                  dueDate: null,
                  createdAt: now,
                },
              ]),
            }),
          })
          .mockReturnValueOnce({
            values: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: RECIPIENT_ID,
                  dispositionId: DISPOSITION_ID,
                  departmentId: DEPT_KEPEGAWAIAN_ID,
                  status: 'BELUM_DIBACA',
                  followUpNote: null,
                  version: 1,
                  readAt: null,
                  completedAt: null,
                  updatedBy: null,
                  updatedAt: now,
                },
              ]),
            }),
          })
          .mockReturnValueOnce({
            values: vi.fn().mockResolvedValue(undefined),
          });

        const tx = { select: txSelect, insert: txInsert, update: vi.fn() };
        mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

        const mixedCaseDeptId =
          DEPT_KEPEGAWAIAN_ID.slice(0, 12).toUpperCase() +
          DEPT_KEPEGAWAIAN_ID.slice(12);

        const res = await createDispositionPost(
          makeJsonRequest('http://localhost:3000/api/dispositions', 'POST', {
            letterId: LETTER_ID.toUpperCase(),
            recipientDepartmentIds: [
              DEPT_KEPEGAWAIAN_ID.toUpperCase(),
              mixedCaseDeptId,
            ],
            instruction: 'Tindak lanjuti',
          })
        );

        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.disposition.letterId).toBe(LETTER_ID);
        expect(body.recipients).toEqual([
          {
            id: RECIPIENT_ID,
            dispositionId: DISPOSITION_ID,
            departmentId: DEPT_KEPEGAWAIAN_ID,
            departmentName: 'Bagian Kepegawaian',
            departmentPicName: 'Siti Rahma',
            status: 'BELUM_DIBACA',
            version: 1,
          },
        ]);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('GET /api/dispositions', () => {
    it('scopes BAGIAN queries to user.departmentId, escapes ILIKE, and returns load-more metadata', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      const capturedWheres: SQL[] = [];

      // 1: tab counts
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn((arg: SQL) => {
                capturedWheres.push(arg);
                return {
                  groupBy: vi.fn().mockResolvedValue([
                    { status: 'BELUM_DIBACA', count: 2 },
                    { status: 'DIPROSES', count: 1 },
                  ]),
                };
              }),
            }),
          }),
        }),
      });

      // 2: total count
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn((arg: SQL) => {
                  capturedWheres.push(arg);
                  return Promise.resolve([{ count: 2 }]);
                }),
              }),
            }),
          }),
        }),
      });

      // 3: items query (5 innerJoins: dispositions, letters, letterCategories, departments, users)
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockReturnValue({
                          offset: vi.fn().mockResolvedValue([
                            {
                              recipientId: RECIPIENT_ID,
                              dispositionId: DISPOSITION_ID,
                              letterId: LETTER_ID,
                              letterNumber: '112/SM/XII/2026',
                              letterTitle: 'Undangan Rapat',
                              letterDate: '2026-12-15',
                              categoryName: 'Undangan',
                              senderOrRecipient: 'Sekda',
                              fileAssetId: FILE_ASSET_ID,
                              senderUserId: PIMPINAN_USER.id,
                              senderName: PIMPINAN_USER.fullName,
                              departmentId: DEPT_KEPEGAWAIAN_ID,
                              departmentName: 'Bagian Kepegawaian',
                              departmentPicName: 'Siti Rahma',
                              instruction: 'Tindak lanjuti',
                              dueDate: '2026-12-20',
                              status: 'BELUM_DIBACA',
                              followUpNote: null,
                              version: 1,
                              readAt: null,
                              completedAt: null,
                              createdAt: new Date('2026-12-18T01:00:00.000Z'),
                              updatedAt: new Date('2026-12-18T01:00:00.000Z'),
                            },
                          ]),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      });

      const res = await listDispositionsGet(
        new NextRequest(
          'http://localhost:3000/api/dispositions?status=BELUM_DIBACA&q=100%25_test&offset=0&limit=1'
        )
      );

      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toMatchObject({
        total: 2,
        hasMore: true,
        counts: {
          all: 3,
          belumDibaca: 2,
          diproses: 1,
          selesai: 0,
        },
      });
      expect(body.items).toHaveLength(1);

      const compiledCountsWhere = dialect.sqlToQuery(capturedWheres[0]);
      expect(compiledCountsWhere.sql).toContain('"letters"."deleted_at" is null');
      expect(compiledCountsWhere.sql).toContain(
        '"disposition_recipients"."department_id" ='
      );
      expect(compiledCountsWhere.params).toContain(DEPT_KEPEGAWAIAN_ID);

      const compiledListWhere = dialect.sqlToQuery(capturedWheres[1]);
      expect(compiledListWhere.params).toContain('%100\\%\\_test%');
    });
  });

  describe('GET & PATCH /api/dispositions/[recipientId]', () => {
    it('returns 403 when BAGIAN reads or updates another department disposition', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      // GET detail query
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    innerJoin: vi.fn().mockReturnValue({
                      where: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                          {
                            recipientId: RECIPIENT_ID,
                            dispositionId: DISPOSITION_ID,
                            letterId: LETTER_ID,
                            letterType: 'MASUK',
                            letterNumber: '112/SM/XII/2026',
                            letterTitle: 'Undangan',
                            categoryId: CATEGORY_ID,
                            categoryName: 'Undangan',
                            senderOrRecipient: 'Sekda',
                            letterDate: '2026-12-15',
                            letterRecordedAt: new Date('2026-12-16T01:00:00.000Z'),
                            letterNotes: null,
                            fileAssetId: FILE_ASSET_ID,
                            originalFilename: 'surat.pdf',
                            mimeType: 'application/pdf',
                            originalSizeBytes: 1000,
                            storedSizeBytes: 500,
                            isCompressed: true,
                            senderUserId: PIMPINAN_USER.id,
                            senderName: PIMPINAN_USER.fullName,
                            departmentId: DEPT_KEUANGAN_ID,
                            departmentName: 'Bagian Keuangan',
                            departmentPicName: 'Dedi Pratama',
                            instruction: 'Tindak lanjuti',
                            dueDate: null,
                            status: 'BELUM_DIBACA',
                            followUpNote: null,
                            version: 1,
                            readAt: null,
                            completedAt: null,
                            updatedBy: null,
                            createdAt: new Date('2026-12-18T01:00:00.000Z'),
                            updatedAt: new Date('2026-12-18T01:00:00.000Z'),
                          },
                        ]),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
      });

      const getRes = await getDispositionDetailRoute(
        new NextRequest(`http://localhost:3000/api/dispositions/${RECIPIENT_ID}`),
        { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
      );
      expect(getRes.status).toBe(403);

      // PATCH another department's disposition
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([
                    {
                      recipientId: RECIPIENT_ID,
                      dispositionId: DISPOSITION_ID,
                      departmentId: DEPT_KEUANGAN_ID,
                      departmentName: 'Bagian Keuangan',
                      status: 'BELUM_DIBACA',
                      followUpNote: null,
                      version: 1,
                      readAt: null,
                      completedAt: null,
                      letterId: LETTER_ID,
                      letterNumber: '112/SM/XII/2026',
                      letterTitle: 'Undangan',
                      senderUserId: PIMPINAN_USER.id,
                    },
                  ]),
                }),
              }),
            }),
          }),
        }),
      });
      const txUpdate = vi.fn();
      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelect, update: txUpdate, insert: vi.fn() })
      );

      const patchRes = await patchDispositionRoute(
        makeJsonRequest(
          `http://localhost:3000/api/dispositions/${RECIPIENT_ID}`,
          'PATCH',
          {
            status: 'DIPROSES',
            expectedVersion: 1,
          }
        ),
        { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
      );

      expect(patchRes.status).toBe(403);
      expect(txUpdate).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('returns 409 on optimistic version conflict (Review Focus #1)', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([
                    {
                      recipientId: RECIPIENT_ID,
                      dispositionId: DISPOSITION_ID,
                      departmentId: DEPT_KEPEGAWAIAN_ID,
                      departmentName: 'Bagian Kepegawaian',
                      status: 'DIPROSES',
                      followUpNote: null,
                      version: 2,
                      readAt: new Date('2026-12-18T01:00:00.000Z'),
                      completedAt: null,
                      letterId: LETTER_ID,
                      letterNumber: '112/SM/XII/2026',
                      letterTitle: 'Undangan',
                      senderUserId: PIMPINAN_USER.id,
                    },
                  ]),
                }),
              }),
            }),
          }),
        }),
      });

      const txUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      const txInsert = vi.fn();

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelect, update: txUpdate, insert: txInsert })
      );

      const res = await patchDispositionRoute(
        makeJsonRequest(
          `http://localhost:3000/api/dispositions/${RECIPIENT_ID}`,
          'PATCH',
          {
            status: 'SELESAI',
            followUpNote: 'Sudah selesai',
            expectedVersion: 1,
          }
        ),
        { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
      );

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error:
          'Status disposisi telah diperbarui pengguna lain, silakan muat ulang',
      });
      expect(txInsert).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('updates status, sets readAt & completedAt, notifies sender, and logs DISPOSITION_UPDATED', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      const now = new Date('2026-12-18T05:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);

      try {
        const txSelect = vi
          .fn()
          // 1: existing recipient inside tx
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                      limit: vi.fn().mockResolvedValue([
                        {
                          recipientId: RECIPIENT_ID,
                          dispositionId: DISPOSITION_ID,
                          departmentId: DEPT_KEPEGAWAIAN_ID,
                          departmentName: 'Bagian Kepegawaian',
                          status: 'BELUM_DIBACA',
                          followUpNote: null,
                          version: 1,
                          readAt: null,
                          completedAt: null,
                          letterId: LETTER_ID,
                          letterNumber: '112/SM/XII/2026',
                          letterTitle: 'Undangan',
                          senderUserId: PIMPINAN_USER.id,
                        },
                      ]),
                    }),
                  }),
                }),
              }),
            }),
          })
          // 2: detail fetch after update
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    innerJoin: vi.fn().mockReturnValue({
                      innerJoin: vi.fn().mockReturnValue({
                        innerJoin: vi.fn().mockReturnValue({
                          where: vi.fn().mockReturnValue({
                            limit: vi.fn().mockResolvedValue([
                              {
                                recipientId: RECIPIENT_ID,
                                dispositionId: DISPOSITION_ID,
                                letterId: LETTER_ID,
                                letterType: 'MASUK',
                                letterNumber: '112/SM/XII/2026',
                                letterTitle: 'Undangan',
                                categoryId: CATEGORY_ID,
                                categoryName: 'Undangan',
                                senderOrRecipient: 'Sekda',
                                letterDate: '2026-12-15',
                                letterRecordedAt: new Date(
                                  '2026-12-16T01:00:00.000Z'
                                ),
                                letterNotes: null,
                                fileAssetId: FILE_ASSET_ID,
                                originalFilename: 'surat.pdf',
                                mimeType: 'application/pdf',
                                originalSizeBytes: 1000,
                                storedSizeBytes: 500,
                                isCompressed: true,
                                senderUserId: PIMPINAN_USER.id,
                                senderName: PIMPINAN_USER.fullName,
                                departmentId: DEPT_KEPEGAWAIAN_ID,
                                departmentName: 'Bagian Kepegawaian',
                                departmentPicName: 'Siti Rahma',
                                instruction: 'Tindak lanjuti',
                                dueDate: null,
                                status: 'SELESAI',
                                followUpNote: 'Sudah dijalankan',
                                version: 2,
                                readAt: now,
                                completedAt: now,
                                updatedBy: BAGIAN_USER.id,
                                createdAt: new Date('2026-12-18T01:00:00.000Z'),
                                updatedAt: now,
                              },
                            ]),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          });

        const setPayloads: Array<Record<string, unknown>> = [];
        const txUpdate = vi.fn().mockReturnValue({
          set: vi.fn((vals: Record<string, unknown>) => {
            setPayloads.push(vals);
            return {
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: RECIPIENT_ID,
                    dispositionId: DISPOSITION_ID,
                    departmentId: DEPT_KEPEGAWAIAN_ID,
                    status: 'SELESAI',
                    followUpNote: 'Sudah dijalankan',
                    version: 2,
                    readAt: now,
                    completedAt: now,
                    updatedBy: BAGIAN_USER.id,
                    updatedAt: now,
                  },
                ]),
              }),
            };
          }),
        });

        const insertedNotifications: unknown[] = [];
        const txInsert = vi.fn().mockReturnValue({
          values: vi.fn((vals: unknown) => {
            insertedNotifications.push(vals);
            return Promise.resolve(undefined);
          }),
        });

        const tx = { select: txSelect, update: txUpdate, insert: txInsert };
        mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

        const res = await patchDispositionRoute(
          makeJsonRequest(
            `http://localhost:3000/api/dispositions/${RECIPIENT_ID}`,
            'PATCH',
            {
              status: 'SELESAI',
              followUpNote: 'Sudah dijalankan',
              expectedVersion: 1,
            }
          ),
          { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.disposition.status).toBe('SELESAI');
        expect(body.disposition.version).toBe(2);
        expect(setPayloads[0]).toMatchObject({
          status: 'SELESAI',
          followUpNote: 'Sudah dijalankan',
          readAt: now,
          completedAt: now,
          updatedBy: BAGIAN_USER.id,
        });
        expect(insertedNotifications[0]).toMatchObject({
          userId: PIMPINAN_USER.id,
          type: 'DISPOSITION_UPDATED',
          referenceType: 'disposition_recipient',
          referenceId: RECIPIENT_ID,
        });
        expect(mockRecordAuditLog).toHaveBeenCalledWith(
          expect.objectContaining({
            actorUserId: BAGIAN_USER.id,
            action: 'DISPOSITION_UPDATED',
            entityType: 'disposition_recipient',
            entityId: RECIPIENT_ID,
          }),
          tx
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('returns 400 on malformed recipientId, 404 when missing/soft-deleted, and clears completedAt on reopen', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const badRes = await patchDispositionRoute(
        makeJsonRequest(
          'http://localhost:3000/api/dispositions/not-a-uuid',
          'PATCH',
          { status: 'DIPROSES', expectedVersion: 1 }
        ),
        { params: Promise.resolve({ recipientId: 'not-a-uuid' }) }
      );
      expect(badRes.status).toBe(400);

      // Soft-deleted letter / missing recipient -> 404
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({
          select: vi.fn().mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                      limit: vi.fn().mockResolvedValue([]),
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: vi.fn(),
          insert: vi.fn(),
        })
      );
      const missingRes = await patchDispositionRoute(
        makeJsonRequest(
          `http://localhost:3000/api/dispositions/${RECIPIENT_ID}`,
          'PATCH',
          { status: 'DIPROSES', expectedVersion: 1 }
        ),
        { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
      );
      expect(missingRes.status).toBe(404);

      // Reopen SELESAI -> DIPROSES by sender themselves: preserves readAt, clears completedAt, skips self-notification
      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });
      const initialReadAt = new Date('2026-12-17T08:00:00.000Z');
      const now = new Date('2026-12-18T06:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(now);
      try {
        const setPayloads: Array<Record<string, unknown>> = [];
        const txInsert = vi.fn();
        mockDbTransaction.mockImplementationOnce(async (cb) =>
          cb({
            select: vi
              .fn()
              .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    innerJoin: vi.fn().mockReturnValue({
                      innerJoin: vi.fn().mockReturnValue({
                        where: vi.fn().mockReturnValue({
                          limit: vi.fn().mockResolvedValue([
                            {
                              recipientId: RECIPIENT_ID,
                              dispositionId: DISPOSITION_ID,
                              departmentId: DEPT_KEPEGAWAIAN_ID,
                              departmentName: 'Bagian Kepegawaian',
                              status: 'SELESAI',
                              followUpNote: 'Catatan lama',
                              version: 2,
                              readAt: initialReadAt,
                              completedAt: initialReadAt,
                              letterId: LETTER_ID,
                              letterNumber: '112/SM/XII/2026',
                              letterTitle: 'Undangan',
                              senderUserId: PIMPINAN_USER.id,
                            },
                          ]),
                        }),
                      }),
                    }),
                  }),
                }),
              })
              .mockReturnValueOnce({
                from: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    innerJoin: vi.fn().mockReturnValue({
                      innerJoin: vi.fn().mockReturnValue({
                        innerJoin: vi.fn().mockReturnValue({
                          innerJoin: vi.fn().mockReturnValue({
                            innerJoin: vi.fn().mockReturnValue({
                              where: vi.fn().mockReturnValue({
                                limit: vi.fn().mockResolvedValue([
                                  {
                                    recipientId: RECIPIENT_ID,
                                    dispositionId: DISPOSITION_ID,
                                    letterId: LETTER_ID,
                                    letterType: 'MASUK',
                                    letterNumber: '112/SM/XII/2026',
                                    letterTitle: 'Undangan',
                                    categoryId: CATEGORY_ID,
                                    categoryName: 'Undangan',
                                    senderOrRecipient: 'Sekda',
                                    letterDate: '2026-12-15',
                                    letterRecordedAt: initialReadAt,
                                    letterNotes: null,
                                    fileAssetId: FILE_ASSET_ID,
                                    originalFilename: 'surat.pdf',
                                    mimeType: 'application/pdf',
                                    originalSizeBytes: 1000,
                                    storedSizeBytes: 500,
                                    isCompressed: true,
                                    senderUserId: PIMPINAN_USER.id,
                                    senderName: PIMPINAN_USER.fullName,
                                    departmentId: DEPT_KEPEGAWAIAN_ID,
                                    departmentName: 'Bagian Kepegawaian',
                                    departmentPicName: 'Siti Rahma',
                                    instruction: 'Tindak lanjuti',
                                    dueDate: null,
                                    status: 'DIPROSES',
                                    followUpNote: 'Catatan lama',
                                    version: 3,
                                    readAt: initialReadAt,
                                    completedAt: null,
                                    updatedBy: PIMPINAN_USER.id,
                                    createdAt: initialReadAt,
                                    updatedAt: now,
                                  },
                                ]),
                              }),
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            update: vi.fn().mockReturnValue({
              set: vi.fn((vals: Record<string, unknown>) => {
                setPayloads.push(vals);
                return {
                  where: vi.fn().mockReturnValue({
                    returning: vi.fn().mockResolvedValue([
                      {
                        id: RECIPIENT_ID,
                        dispositionId: DISPOSITION_ID,
                        departmentId: DEPT_KEPEGAWAIAN_ID,
                        status: 'DIPROSES',
                        followUpNote: 'Catatan lama',
                        version: 3,
                        readAt: initialReadAt,
                        completedAt: null,
                        updatedBy: PIMPINAN_USER.id,
                        updatedAt: now,
                      },
                    ]),
                  }),
                };
              }),
            }),
            insert: txInsert,
          })
        );

        const reopenRes = await patchDispositionRoute(
          makeJsonRequest(
            `http://localhost:3000/api/dispositions/${RECIPIENT_ID}`,
            'PATCH',
            { status: 'DIPROSES', expectedVersion: 2 }
          ),
          { params: Promise.resolve({ recipientId: RECIPIENT_ID }) }
        );

        expect(reopenRes.status).toBe(200);
        expect(setPayloads[0]).toMatchObject({
          status: 'DIPROSES',
          followUpNote: 'Catatan lama',
          readAt: initialReadAt,
          completedAt: null,
        });
        expect(txInsert).not.toHaveBeenCalled();
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Unread count & actionable dispositions helpers', () => {
    it('returns 0 / empty for BAGIAN user without departmentId and scopes queries properly otherwise', async () => {
      const noDeptBagian: SessionUser = { ...BAGIAN_USER, departmentId: null };
      expect(await getUnreadDispositionCount(noDeptBagian)).toBe(0);
      expect(await listRecentActionableDispositions(noDeptBagian, 2)).toEqual({
        totalActionable: 0,
        items: [],
      });
      expect(mockDbSelect).not.toHaveBeenCalled();

      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockResolvedValue([{ count: 4 }]),
            }),
          }),
        }),
      });
      expect(await getUnreadDispositionCount(BAGIAN_USER)).toBe(4);
    });

    it('returns actionable dispositions ordered unread-first and scoped for BAGIAN', async () => {
      const capturedWheres: SQL[] = [];
      mockDbSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn((arg: SQL) => {
                  capturedWheres.push(arg);
                  return Promise.resolve([{ count: 3 }]);
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                      orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                          {
                            recipientId: RECIPIENT_ID,
                            dispositionId: DISPOSITION_ID,
                            letterId: LETTER_ID,
                            letterNumber: '112/SM/XII/2026',
                            letterTitle: 'Undangan Rapat',
                            senderUserId: PIMPINAN_USER.id,
                            senderName: PIMPINAN_USER.fullName,
                            departmentId: DEPT_KEPEGAWAIAN_ID,
                            departmentName: 'Bagian Kepegawaian',
                            instruction: 'Hadiri',
                            dueDate: null,
                            status: 'BELUM_DIBACA',
                            version: 1,
                            createdAt: new Date('2026-12-18T02:00:00.000Z'),
                          },
                        ]),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        });

      const res = await listRecentActionableDispositions(BAGIAN_USER, 2);
      expect(res.totalActionable).toBe(3);
      expect(res.items).toHaveLength(1);
      expect(res.items[0]?.status).toBe('BELUM_DIBACA');
      const compiledWhere = dialect.sqlToQuery(capturedWheres[0]);
      expect(compiledWhere.sql).toContain('"letters"."deleted_at" is null');
      expect(compiledWhere.params).toContain(DEPT_KEPEGAWAIAN_ID);
    });
  });

  describe('Notifications routes & backup failure helper', () => {
    it('scopes GET /api/notifications to user.id and validates [id]/read UUID + ownership', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: unauthorizedResponse(),
      });
      expect((await listNotificationsGet(new NextRequest('http://localhost:3000/api/notifications'))).status).toBe(401);

      // Authenticated GET /api/notifications -> scoped to user.id
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const listWheres: SQL[] = [];
      mockDbSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn((arg: SQL) => {
              listWheres.push(arg);
              return {
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([
                    {
                      id: NOTIFICATION_ID,
                      type: 'DISPOSITION_NEW',
                      title: 'Disposisi baru: 112/SM/XII/2026',
                      body: 'Mohon ditindaklanjuti',
                      referenceType: 'disposition_recipient',
                      referenceId: RECIPIENT_ID,
                      isRead: false,
                      createdAt: new Date('2026-12-18T03:00:00.000Z'),
                    },
                  ]),
                }),
              };
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn((arg: SQL) => {
              listWheres.push(arg);
              return Promise.resolve([{ count: 1 }]);
            }),
          }),
        });

      const listRes = await listNotificationsGet(
        new NextRequest('http://localhost:3000/api/notifications?limit=10')
      );
      expect(listRes.status).toBe(200);
      expect(await listRes.json()).toEqual({
        items: [
          {
            id: NOTIFICATION_ID,
            type: 'DISPOSITION_NEW',
            title: 'Disposisi baru: 112/SM/XII/2026',
            body: 'Mohon ditindaklanjuti',
            referenceType: 'disposition_recipient',
            referenceId: RECIPIENT_ID,
            isRead: false,
            createdAt: '2026-12-18T03:00:00.000Z',
          },
        ],
        unreadCount: 1,
      });
      expect(dialect.sqlToQuery(listWheres[0]).params).toContain(BAGIAN_USER.id);
      expect(dialect.sqlToQuery(listWheres[1]).params).toContain(BAGIAN_USER.id);

      // Invalid UUID on [id]/read -> 400
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const badUuidRes = await markNotificationReadPatch(
        new NextRequest('http://localhost:3000/api/notifications/bad-id/read', {
          method: 'PATCH',
        }),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(badUuidRes.status).toBe(400);

      // Notification belonging to another user or missing -> 404
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const capturedUpdateWheres: SQL[] = [];
      mockDbUpdate.mockReturnValueOnce({
        set: vi.fn().mockReturnValue({
          where: vi.fn((arg: SQL) => {
            capturedUpdateWheres.push(arg);
            return {
              returning: vi.fn().mockResolvedValue([]),
            };
          }),
        }),
      });
      const notOwnedRes = await markNotificationReadPost(
        new NextRequest(
          `http://localhost:3000/api/notifications/${NOTIFICATION_ID}/read`,
          { method: 'POST' }
        ),
        { params: Promise.resolve({ id: NOTIFICATION_ID }) }
      );
      expect(notOwnedRes.status).toBe(404);
      const compiledWhere = dialect.sqlToQuery(capturedUpdateWheres[0]);
      expect(compiledWhere.sql).toContain('"notifications"."user_id" =');
      expect(compiledWhere.params).toContain(BAGIAN_USER.id);
      expect(compiledWhere.params).toContain(NOTIFICATION_ID);

      // Owned notification -> 200
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockDbUpdate.mockReturnValueOnce({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: NOTIFICATION_ID,
                type: 'DISPOSITION_NEW',
                title: 'Disposisi baru: 112/SM/XII/2026',
                body: 'Mohon ditindaklanjuti',
                referenceType: 'disposition_recipient',
                referenceId: RECIPIENT_ID,
                isRead: true,
                createdAt: new Date('2026-12-18T03:00:00.000Z'),
              },
            ]),
          }),
        }),
      });
      const ownedRes = await markNotificationReadPatch(
        new NextRequest(
          `http://localhost:3000/api/notifications/${NOTIFICATION_ID}/read`,
          { method: 'PATCH' }
        ),
        { params: Promise.resolve({ id: NOTIFICATION_ID }) }
      );
      expect(ownedRes.status).toBe(200);
      expect(await ownedRes.json()).toEqual({
        ok: true,
        notification: {
          id: NOTIFICATION_ID,
          type: 'DISPOSITION_NEW',
          title: 'Disposisi baru: 112/SM/XII/2026',
          body: 'Mohon ditindaklanjuti',
          referenceType: 'disposition_recipient',
          referenceId: RECIPIENT_ID,
          isRead: true,
          createdAt: '2026-12-18T03:00:00.000Z',
        },
      });

      // Mark all read -> scoped to user.id
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const readAllWhere: SQL[] = [];
      mockDbUpdate.mockReturnValueOnce({
        set: vi.fn().mockReturnValue({
          where: vi.fn((arg: SQL) => {
            readAllWhere.push(arg);
            return {
              returning: vi.fn().mockResolvedValue([{ id: NOTIFICATION_ID }]),
            };
          }),
        }),
      });
      const readAllRes = await markAllNotificationsReadPost();
      expect(readAllRes.status).toBe(200);
      expect(await readAllRes.json()).toEqual({ ok: true, updatedCount: 1 });
      expect(dialect.sqlToQuery(readAllWhere[0]).params).toContain(BAGIAN_USER.id);
    });

    it('notifyAdminsBackupFailed inserts BACKUP_FAILED notification for every active ADMIN', async () => {
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ id: ADMIN_USER.id }]),
        }),
      });
      const insertedRows: unknown[] = [];
      mockDbInsert.mockReturnValueOnce({
        values: vi.fn((vals: unknown) => {
          insertedRows.push(vals);
          return Promise.resolve(undefined);
        }),
      });

      await notifyAdminsBackupFailed({
        backupJobId: BACKUP_JOB_ID,
        errorMessage: 'Koneksi Google Drive terputus',
      });

      expect(insertedRows[0]).toEqual([
        expect.objectContaining({
          userId: ADMIN_USER.id,
          type: 'BACKUP_FAILED',
          referenceType: 'backup_job',
          referenceId: BACKUP_JOB_ID,
          body: 'Koneksi Google Drive terputus',
          isRead: false,
        }),
      ]);
    });
  });

  describe('GET /api/admin/departments', () => {
    it('returns departments sorted alphabetically for any authenticated user', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          leftJoin: vi.fn().mockReturnValue({
            leftJoin: vi.fn().mockReturnValue({
              groupBy: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    id: DEPT_KEPEGAWAIAN_ID,
                    name: 'Bagian Kepegawaian',
                    picName: 'Siti Rahma',
                    userCount: 1,
                    dispositionCount: 2,
                  },
                  {
                    id: DEPT_KEUANGAN_ID,
                    name: 'Bagian Keuangan',
                    picName: 'Dedi Pratama',
                    userCount: 0,
                    dispositionCount: 0,
                  },
                ]),
              }),
            }),
          }),
        }),
      });

      const res = await listDepartmentsGet();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        departments: [
          {
            id: DEPT_KEPEGAWAIAN_ID,
            name: 'Bagian Kepegawaian',
            picName: 'Siti Rahma',
            userCount: 1,
            dispositionCount: 2,
          },
          {
            id: DEPT_KEUANGAN_ID,
            name: 'Bagian Keuangan',
            picName: 'Dedi Pratama',
            userCount: 0,
            dispositionCount: 0,
          },
        ],
      });
      expect(mockRequireApiSession).toHaveBeenCalledWith();
    });
  });
});
