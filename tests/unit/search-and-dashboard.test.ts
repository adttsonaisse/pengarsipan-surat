import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockDbSelect = vi.fn();
const mockDbExecute = vi.fn();

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    execute: (...args: unknown[]) => mockDbExecute(...args),
  },
}));

import {
  getDashboardSummary,
  getIndonesianGreeting,
  getJakartaMonthBounds,
} from '@/lib/archive/dashboard';
import { formatRelativeTimeId } from '@/components/archive/letter-formatters';
import {
  normalizeSearchParams,
  searchArchives,
  SearchValidationError,
} from '@/lib/archive/search';
import { GET as searchRouteGet } from '@/app/api/search/route';
import { GET as dashboardRouteGet } from '@/app/api/dashboard/route';

const dialect = new PgDialect();

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina Setiawati',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf Tata Usaha',
  role: 'STAF_TU',
  departmentId: null,
};

const VALID_UUID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CATEGORY_UUID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FILE_ASSET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

function unauthorizedResponse() {
  return new Response(
    JSON.stringify({ error: 'Sesi tidak valid atau telah berakhir' }),
    { status: 401 }
  );
}

describe('getIndonesianGreeting', () => {
  it('returns time-appropriate Indonesian greeting across all day bands', () => {
    expect(getIndonesianGreeting(4)).toBe('Selamat pagi');
    expect(getIndonesianGreeting(8)).toBe('Selamat pagi');
    expect(getIndonesianGreeting(10)).toBe('Selamat pagi');

    expect(getIndonesianGreeting(11)).toBe('Selamat siang');
    expect(getIndonesianGreeting(13)).toBe('Selamat siang');
    expect(getIndonesianGreeting(14)).toBe('Selamat siang');

    expect(getIndonesianGreeting(15)).toBe('Selamat sore');
    expect(getIndonesianGreeting(16)).toBe('Selamat sore');
    expect(getIndonesianGreeting(17)).toBe('Selamat sore');

    expect(getIndonesianGreeting(18)).toBe('Selamat malam');
    expect(getIndonesianGreeting(21)).toBe('Selamat malam');
    expect(getIndonesianGreeting(0)).toBe('Selamat malam');
    expect(getIndonesianGreeting(3)).toBe('Selamat malam');
  });
});

describe('getJakartaMonthBounds', () => {
  it('computes UTC instants matching Asia/Jakarta month start and next month start', () => {
    const { monthStart, nextMonthStart } = getJakartaMonthBounds(
      new Date('2026-12-18T10:00:00.000Z')
    );
    expect(monthStart.toISOString()).toBe('2026-11-30T17:00:00.000Z');
    expect(nextMonthStart.toISOString()).toBe('2026-12-31T17:00:00.000Z');
  });

  it('handles UTC late-night rollover into next Jakarta day/month', () => {
    // 2026-12-31T18:00:00Z is already 2027-01-01 01:00 WIB
    const { monthStart, nextMonthStart } = getJakartaMonthBounds(
      new Date('2026-12-31T18:00:00.000Z')
    );
    expect(monthStart.toISOString()).toBe('2026-12-31T17:00:00.000Z');
    expect(nextMonthStart.toISOString()).toBe('2027-01-31T17:00:00.000Z');
  });
});

describe('normalizeSearchParams', () => {
  it('defaults to ALL, newest sort, page 1, and clamps pageSize', () => {
    expect(normalizeSearchParams({})).toMatchObject({
      kind: 'ALL',
      sort: 'newest',
      page: 1,
      pageSize: 10,
    });

    expect(normalizeSearchParams({ pageSize: 200 }).pageSize).toBe(50);
    expect(normalizeSearchParams({ pageSize: 0 }).pageSize).toBe(1);
    expect(normalizeSearchParams({ pageSize: -10 }).pageSize).toBe(1);
    expect(normalizeSearchParams({ page: 0 }).page).toBe(1);
    expect(
      normalizeSearchParams({ q: '  rapat koordinasi  ', categoryOrTypeId: 'ALL' })
    ).toMatchObject({
      q: 'rapat koordinasi',
      categoryOrTypeId: undefined,
    });
  });

  it('rejects invalid categoryOrTypeId UUID and invalid date formats', () => {
    expect(() =>
      normalizeSearchParams({ categoryOrTypeId: 'invalid-uuid' })
    ).toThrow(SearchValidationError);
    expect(() =>
      normalizeSearchParams({ dateFrom: '2026-02-30' })
    ).toThrow(SearchValidationError);
    expect(() =>
      normalizeSearchParams({ dateTo: '18-12-2026' })
    ).toThrow(SearchValidationError);
  });
});

describe('searchArchives & GET /api/search', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockDbSelect.mockReset();
    mockDbExecute.mockReset();
  });

  it('returns 401 when unauthenticated on GET /api/search', async () => {
    mockRequireApiSession.mockResolvedValueOnce({
      response: unauthorizedResponse(),
    });
    const res = await searchRouteGet(
      new NextRequest('http://localhost:3000/api/search?q=rapat')
    );
    expect(res.status).toBe(401);
  });

  it('returns 400 when GET /api/search receives invalid UUID, date, kind, or sort', async () => {
    mockRequireApiSession.mockResolvedValue({ user: STAF_TU_USER });

    const invalidUuidRes = await searchRouteGet(
      new NextRequest(
        'http://localhost:3000/api/search?categoryOrTypeId=not-a-uuid'
      )
    );
    expect(invalidUuidRes.status).toBe(400);

    const invalidDateRes = await searchRouteGet(
      new NextRequest('http://localhost:3000/api/search?dateFrom=2026-99-99')
    );
    expect(invalidDateRes.status).toBe(400);

    const invalidKindRes = await searchRouteGet(
      new NextRequest('http://localhost:3000/api/search?kind=UNKNOWN')
    );
    expect(invalidKindRes.status).toBe(400);

    const invalidSortRes = await searchRouteGet(
      new NextRequest('http://localhost:3000/api/search?sort=random')
    );
    expect(invalidSortRes.status).toBe(400);

    expect(mockDbExecute).not.toHaveBeenCalled();
  });

  it('builds parameterized UNION ALL SQL with deleted_at guards, ILIKE escaping, effective_date, and deterministic ordering', async () => {
    mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
    mockDbExecute.mockResolvedValueOnce({
      rows: [
        {
          total_count: 2,
          clamped_page: 2,
          id: VALID_UUID,
          kind: 'MASUK',
          title: 'Undangan Rapat 100%_Valid',
          letter_number: '112/SM/XII/2026',
          category_or_type_id: CATEGORY_UUID,
          category_or_type_name: 'Undangan',
          badge_color: null,
          sender_or_recipient: 'Sekretariat Daerah',
          letter_date: '2026-12-15',
          effective_date: '2026-12-15',
          recorded_at: new Date('2026-12-16T02:30:00.000Z'),
          notes: 'Catatan penting',
          file_asset_id: FILE_ASSET_ID,
          original_filename: 'undangan.pdf',
          mime_type: 'application/pdf',
          original_size_bytes: 2048,
          stored_size_bytes: 1024,
          is_compressed: true,
        },
      ],
    });

    const url = new URL('http://localhost:3000/api/search');
    url.searchParams.set('q', '100%_\\test');
    url.searchParams.set('kind', 'MASUK');
    url.searchParams.set('categoryOrTypeId', CATEGORY_UUID);
    url.searchParams.set('dateFrom', '2026-12-01');
    url.searchParams.set('dateTo', '2026-12-31');
    url.searchParams.set('sort', 'title_asc');
    url.searchParams.set('page', '2');
    url.searchParams.set('pageSize', '25');

    const res = await searchRouteGet(new NextRequest(url));
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      items: Array<{
        id: string;
        kind: string;
        title: string;
        letterNumber: string | null;
        effectiveDate: string;
      }>;
      total: number;
      page: number;
      pageSize: number;
    };

    expect(body).toMatchObject({
      total: 2,
      page: 2,
      pageSize: 25,
    });
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      id: VALID_UUID,
      kind: 'MASUK',
      title: 'Undangan Rapat 100%_Valid',
      letterNumber: '112/SM/XII/2026',
      effectiveDate: '2026-12-15',
    });

    expect(mockDbExecute).toHaveBeenCalledTimes(1);
    const compiled = dialect.sqlToQuery(mockDbExecute.mock.calls[0]?.[0] as SQL);
    expect(compiled.sql).toContain('UNION ALL');
    expect(compiled.sql).toContain('l.deleted_at IS NULL');
    expect(compiled.sql).toContain('od.deleted_at IS NULL');
    expect(compiled.sql).toContain("AT TIME ZONE 'Asia/Jakarta'");
    expect(compiled.sql).toContain('lower(u.title) ASC, u.id ASC');
    expect(compiled.sql).toContain("ESCAPE '\\'");
    expect(compiled.params).toContain('%100\\%\\_\\\\test%');
    expect(compiled.params).toContain('MASUK');
    expect(compiled.params).toContain(CATEGORY_UUID);
    expect(compiled.params).toContain('2026-12-01');
    expect(compiled.params).toContain('2026-12-31');
    expect(compiled.params).toContain(2);
    expect(compiled.params).toContain(25);
  });

  it('uses newest and oldest deterministic tie-breaking orderings and returns empty items when total is 0', async () => {
    mockDbExecute.mockResolvedValue({
      rows: [
        {
          total_count: 0,
          clamped_page: 1,
          id: null,
        },
      ],
    });

    const oldestResult = await searchArchives({
      q: 'tidak-ada',
      kind: 'ALL',
      sort: 'oldest',
      page: 5,
      pageSize: 100,
    });
    expect(oldestResult).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 50,
    });

    const oldestSql = dialect.sqlToQuery(mockDbExecute.mock.calls[0]?.[0] as SQL);
    expect(oldestSql.sql).toContain('u.recorded_at ASC, u.id ASC');

    await searchArchives({ kind: 'DOKUMEN', sort: 'newest' });
    const newestSql = dialect.sqlToQuery(mockDbExecute.mock.calls[1]?.[0] as SQL);
    expect(newestSql.sql).toContain('u.recorded_at DESC, u.id DESC');
  });
});

describe('getDashboardSummary & GET /api/dashboard', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockDbSelect.mockReset();
    mockDbExecute.mockReset();
  });

  it('returns 401 when unauthenticated on GET /api/dashboard', async () => {
    mockRequireApiSession.mockResolvedValueOnce({
      response: unauthorizedResponse(),
    });

    const res = await dashboardRouteGet();
    expect(res.status).toBe(401);
  });

  it('returns zero KPIs and null latest letters on empty database (AC-001.3)', async () => {
    mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    });
    for (let i = 0; i < 3; i += 1) {
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([]),
                }),
              }),
            }),
          }),
        }),
      });
    }
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([{ count: 0 }]),
          }),
        }),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  orderBy: vi.fn().mockReturnValue({
                    limit: vi.fn().mockResolvedValue([]),
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    });

    const res = await dashboardRouteGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      kpis: {
        totalLetters: 0,
        lettersThisMonth: 0,
        totalOtherDocuments: 0,
      },
      latestMasuk: null,
      latestKeluar: null,
      recentLetters: [],
      actionableDispositions: {
        totalActionable: 0,
        items: [],
      },
      latestBackup: null,
    });
  });

  it('enforces deleted_at IS NULL across all KPI & list queries and maps non-deleted records', async () => {
    const masukRow = {
      id: VALID_UUID,
      letterType: 'MASUK',
      letterNumber: '112/SM/XII/2026',
      title: 'Undangan Rapat',
      categoryId: CATEGORY_UUID,
      categoryName: 'Undangan',
      senderOrRecipient: 'Sekretariat Daerah',
      letterDate: '2026-12-15',
      recordedAt: new Date('2026-12-18T02:00:00.000Z'),
      fileAssetId: FILE_ASSET_ID,
      originalFilename: 'masuk.pdf',
      mimeType: 'application/pdf',
      originalSizeBytes: 2000,
      storedSizeBytes: 1000,
      isCompressed: true,
    };

    const keluarRow = {
      ...masukRow,
      id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      letterType: 'KELUAR',
      letterNumber: '045/SK/XII/2026',
      title: 'Surat Tugas',
      senderOrRecipient: 'Inspektorat',
      originalFilename: 'keluar.jpg',
      mimeType: 'image/jpeg',
      isCompressed: false,
    };

    const backupRow = {
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      triggerType: 'OTOMATIS',
      status: 'BERHASIL',
      totalFiles: 12,
      totalSizeBytes: 5242880,
      errorMessage: null,
      startedAt: new Date('2026-12-17T19:00:00.000Z'),
      finishedAt: new Date('2026-12-17T19:01:30.000Z'),
    };

    const whereArgs: SQL[] = [];
    const captureCountSelect = (count: number) => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn((arg: SQL) => {
          whereArgs.push(arg);
          return Promise.resolve([{ count }]);
        }),
      }),
    });
    const captureLetterSelect = (rows: unknown[]) => ({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn((arg: SQL) => {
              whereArgs.push(arg);
              return {
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue(rows),
                }),
              };
            }),
          }),
        }),
      }),
    });

    mockDbSelect
      .mockReturnValueOnce(captureCountSelect(14))
      .mockReturnValueOnce(captureCountSelect(5))
      .mockReturnValueOnce(captureCountSelect(9))
      .mockReturnValueOnce(captureLetterSelect([masukRow]))
      .mockReturnValueOnce(captureLetterSelect([keluarRow]))
      .mockReturnValueOnce(captureLetterSelect([keluarRow, masukRow]))
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([backupRow]),
          }),
        }),
      });

    const summary = await getDashboardSummary(
      new Date('2026-12-18T10:00:00.000Z')
    );

    expect(summary.kpis).toEqual({
      totalLetters: 14,
      lettersThisMonth: 5,
      totalOtherDocuments: 9,
    });
    expect(summary.latestMasuk?.letterNumber).toBe('112/SM/XII/2026');
    expect(summary.latestKeluar?.letterNumber).toBe('045/SK/XII/2026');
    expect(summary.recentLetters).toHaveLength(2);
    expect(summary.recentLetters[0]?.recordedAt).toBe(
      '2026-12-18T02:00:00.000Z'
    );
    expect(summary.latestBackup).toEqual({
      id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      triggerType: 'OTOMATIS',
      status: 'BERHASIL',
      totalFiles: 12,
      totalSizeBytes: 5242880,
      errorMessage: null,
      startedAt: '2026-12-17T19:00:00.000Z',
      finishedAt: '2026-12-17T19:01:30.000Z',
    });

    expect(whereArgs).toHaveLength(6);
    const compiledWheres = whereArgs.map((arg) => dialect.sqlToQuery(arg));
    expect(compiledWheres[0]?.sql).toContain('"letters"."deleted_at" is null');
    expect(compiledWheres[1]?.sql).toContain('"letters"."deleted_at" is null');
    expect(compiledWheres[2]?.sql).toContain(
      '"other_documents"."deleted_at" is null'
    );
    expect(compiledWheres[3]?.sql).toContain('"letters"."deleted_at" is null');
    expect(compiledWheres[4]?.sql).toContain('"letters"."deleted_at" is null');
    expect(compiledWheres[5]?.sql).toContain('"letters"."deleted_at" is null');
  });

  it('scopes actionableDispositions by departmentId for BAGIAN users in getDashboardSummary', async () => {
    const deptId = '55555555-5555-4555-8555-555555555555';
    const bagianUser: SessionUser = {
      id: '44444444-4444-4444-8444-444444444444',
      fullName: 'Siti Rahma',
      email: 'kepegawaian@instansi.go.id',
      jobTitle: 'Kepala Bagian Kepegawaian',
      role: 'BAGIAN',
      departmentId: deptId,
    };

    const capturedDispWheres: SQL[] = [];

    const emptyCountSelect = () => ({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    });
    const emptyLetterSelect = () => ({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      }),
    });

    mockDbSelect
      .mockReturnValueOnce(emptyCountSelect())
      .mockReturnValueOnce(emptyCountSelect())
      .mockReturnValueOnce(emptyCountSelect())
      .mockReturnValueOnce(emptyLetterSelect())
      .mockReturnValueOnce(emptyLetterSelect())
      .mockReturnValueOnce(emptyLetterSelect())
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn((arg: SQL) => {
                capturedDispWheres.push(arg);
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
                  where: vi.fn((arg: SQL) => {
                    capturedDispWheres.push(arg);
                    return {
                      orderBy: vi.fn().mockReturnValue({
                        limit: vi.fn().mockResolvedValue([
                          {
                            recipientId: '11111111-1111-4111-8111-111111111119',
                            dispositionId: '22222222-2222-4222-8222-222222222229',
                            letterId: VALID_UUID,
                            letterNumber: '115/SM/XII/2026',
                            letterTitle: 'Edaran Cuti Bersama',
                            senderUserId: STAF_TU_USER.id,
                            senderName: STAF_TU_USER.fullName,
                            departmentId: deptId,
                            departmentName: 'Bagian Kepegawaian',
                            instruction: 'Tindak lanjuti segera',
                            dueDate: '2026-12-20',
                            status: 'BELUM_DIBACA',
                            version: 1,
                            createdAt: new Date('2026-12-18T05:00:00.000Z'),
                          },
                        ]),
                      }),
                    };
                  }),
                }),
              }),
            }),
          }),
        }),
      });

    const summary = await getDashboardSummary(
      bagianUser,
      new Date('2026-12-18T10:00:00.000Z')
    );

    expect(summary.actionableDispositions.totalActionable).toBe(3);
    expect(summary.actionableDispositions.items).toHaveLength(1);
    expect(summary.actionableDispositions.items[0]).toMatchObject({
      letterNumber: '115/SM/XII/2026',
      departmentId: deptId,
      status: 'BELUM_DIBACA',
    });

    expect(capturedDispWheres).toHaveLength(2);
    const compiledDisp = dialect.sqlToQuery(capturedDispWheres[0]!);
    expect(compiledDisp.params).toContain(deptId);
  });
});

describe('formatRelativeTimeId', () => {
  it('formats Indonesian relative timestamps accurately across ranges', () => {
    const now = new Date('2026-12-18T10:00:00.000Z');
    expect(formatRelativeTimeId('2026-12-18T09:59:30.000Z', now)).toBe(
      'Baru saja'
    );
    expect(formatRelativeTimeId('2026-12-18T09:45:00.000Z', now)).toBe(
      '15 menit lalu'
    );
    expect(formatRelativeTimeId('2026-12-18T07:00:00.000Z', now)).toBe(
      '3 jam lalu'
    );
    expect(formatRelativeTimeId('2026-12-17T08:00:00.000Z', now)).toBe(
      'Kemarin'
    );
    expect(formatRelativeTimeId('2026-12-15T08:00:00.000Z', now)).toBe(
      '3 hari lalu'
    );
    expect(formatRelativeTimeId('2026-12-01T08:00:00.000Z', now)).toContain(
      'Des 2026'
    );
  });
});
