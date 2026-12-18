import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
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
import {
  backupJobs,
  departments,
  dispositionRecipients,
  dispositions,
  documentTypes,
  fileAssets,
  letterCategories,
  letters,
  otherDocuments,
  users,
} from '@/db/schema';
import { createTestDb } from '../support/test-db';

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina Setiawati',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf Tata Usaha',
  role: 'STAF_TU',
  departmentId: null,
};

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

  });

  describe('on a real SQLite database', () => {
    let ctx: Awaited<ReturnType<typeof createTestDb>>;
    let userId: string;
    let categoryId: string;
    let typeId: string;
    let seq = 0;
    const g = globalThis as unknown as { __earsipDb?: unknown };

    beforeAll(async () => {
      ctx = await createTestDb();
      g.__earsipDb = ctx.db;
      const [u] = await ctx.db
        .insert(users)
        .values({
          fullName: 'Uji',
          email: 'uji@example.test',
          passwordHash: 'x',
          jobTitle: 'Staf',
          role: 'STAF_TU',
        })
        .returning();
      userId = u.id;
      const [c] = await ctx.db
        .insert(letterCategories)
        .values({ name: 'Undangan', normalizedName: 'undangan' })
        .returning();
      categoryId = c.id;
      const [t] = await ctx.db
        .insert(documentTypes)
        .values({ name: 'Nota', normalizedName: 'nota', badgeColor: '#112233' })
        .returning();
      typeId = t.id;
    });

    afterAll(async () => {
      g.__earsipDb = undefined;
      await ctx.cleanup();
    });

    async function clearAll() {
      await ctx.db.delete(dispositionRecipients);
      await ctx.db.delete(dispositions);
      await ctx.db.delete(letters);
      await ctx.db.delete(otherDocuments);
      await ctx.db.delete(fileAssets);
    }

    async function mkFile() {
      seq += 1;
      const [f] = await ctx.db
        .insert(fileAssets)
        .values({
          originalFilename: `f${seq}.pdf`,
          mimeType: 'application/pdf',
          originalSizeBytes: 2000,
          storedSizeBytes: 1000,
          isCompressed: true,
          storageDriver: 'LOCAL',
          storageKey: `k${seq}`,
          storagePath: `k${seq}`,
          status: 'ATTACHED',
          uploadedBy: userId,
        })
        .returning();
      return f.id;
    }

    async function mkDoc(title: string, recordedAt: Date, notes: string | null = null) {
      await ctx.db.insert(otherDocuments).values({
        title,
        documentTypeId: typeId,
        notes,
        recordedAt,
        fileAssetId: await mkFile(),
        createdBy: userId,
      });
    }

    async function mkLetter(
      over: Partial<typeof letters.$inferInsert> & { title: string }
    ) {
      seq += 1;
      await ctx.db.insert(letters).values({
        letterType: 'MASUK',
        letterNumber: `N-${seq}`,
        categoryId,
        senderOrRecipient: 'Sekda',
        letterDate: '2026-12-15',
        recordedAt: new Date('2026-12-16T02:30:00.000Z'),
        fileAssetId: await mkFile(),
        createdBy: userId,
        ...over,
      });
    }

    beforeEach(async () => {
      await clearAll();
    });

    it('applies Jakarta-midnight date filters to other documents (00:30 WIB 2026-12-18)', async () => {
      await mkDoc('Nota Tengah Malam', new Date('2026-12-17T17:30:00.000Z'));

      const from = await searchArchives({ dateFrom: '2026-12-18' });
      expect(from.items.map((i) => i.title)).toEqual(['Nota Tengah Malam']);
      expect(from.items[0]).toMatchObject({
        kind: 'DOKUMEN',
        effectiveDate: '2026-12-18',
        recordedAt: '2026-12-17T17:30:00.000Z',
        badgeColor: '#112233',
        letterDate: null,
        letterNumber: null,
        senderOrRecipient: null,
      });

      const to = await searchArchives({ dateTo: '2026-12-17' });
      expect(to.items).toEqual([]);
      expect(to.total).toBe(0);

      const exact = await searchArchives({
        dateFrom: '2026-12-18',
        dateTo: '2026-12-18',
      });
      expect(exact.total).toBe(1);
    });

    it('filters letters by letter_date string and maps the letter row', async () => {
      await mkLetter({ title: 'Undangan Rapat', letterDate: '2026-12-15' });
      const hit = await searchArchives({ dateFrom: '2026-12-15', dateTo: '2026-12-15' });
      expect(hit.items).toHaveLength(1);
      expect(hit.items[0]).toMatchObject({
        kind: 'MASUK',
        title: 'Undangan Rapat',
        categoryOrTypeId: categoryId,
        categoryOrTypeName: 'Undangan',
        badgeColor: null,
        senderOrRecipient: 'Sekda',
        letterDate: '2026-12-15',
        effectiveDate: '2026-12-15',
        recordedAt: '2026-12-16T02:30:00.000Z',
        fileAsset: {
          originalFilename: expect.stringMatching(/\.pdf$/),
          mimeType: 'application/pdf',
          originalSizeBytes: 2000,
          storedSizeBytes: 1000,
          isCompressed: true,
        },
      });
      expect((await searchArchives({ dateTo: '2026-12-14' })).total).toBe(0);
    });

    it('matches keywords case-insensitively across the same fields as before', async () => {
      await mkDoc('MEMO Pimpinan', new Date('2026-12-16T02:00:00.000Z'));
      await mkDoc('Lain', new Date('2026-12-16T03:00:00.000Z'), 'ada catatan Rahasia');
      await mkLetter({ title: 'A', letterNumber: 'ZZ-77/ABC' });
      await mkLetter({ title: 'B', senderOrRecipient: 'Dinas Kesehatan' });
      await mkLetter({ title: 'C', notes: 'lampiran Penting' });
      await mkLetter({ title: 'Diskon 100%' });

      const titles = async (q: string) =>
        (await searchArchives({ q })).items.map((i) => i.title).sort();
      expect(await titles('memo')).toEqual(['MEMO Pimpinan']);
      expect(await titles('rahasia')).toEqual(['Lain']);
      expect(await titles('zz-77')).toEqual(['A']);
      expect(await titles('kesehatan')).toEqual(['B']);
      expect(await titles('penting')).toEqual(['C']);
      expect(await titles('100%')).toEqual(['Diskon 100%']);
      expect(await titles('%')).toEqual(['Diskon 100%']);
    });

    it('filters by kind and category/type and excludes soft-deleted rows', async () => {
      await mkDoc('Dok', new Date('2026-12-16T02:00:00.000Z'));
      await mkLetter({ title: 'Masuk', letterType: 'MASUK' });
      await mkLetter({ title: 'Keluar', letterType: 'KELUAR' });
      await mkLetter({ title: 'Terhapus', deletedAt: new Date() });

      const kinds = async (kind: 'ALL' | 'MASUK' | 'KELUAR' | 'DOKUMEN') =>
        (await searchArchives({ kind })).items.map((i) => i.title).sort();
      expect(await kinds('ALL')).toEqual(['Dok', 'Keluar', 'Masuk']);
      expect(await kinds('MASUK')).toEqual(['Masuk']);
      expect(await kinds('KELUAR')).toEqual(['Keluar']);
      expect(await kinds('DOKUMEN')).toEqual(['Dok']);

      const byCat = await searchArchives({ categoryOrTypeId: categoryId });
      expect(byCat.items.map((i) => i.title).sort()).toEqual(['Keluar', 'Masuk']);
      const byType = await searchArchives({ categoryOrTypeId: typeId });
      expect(byType.items.map((i) => i.title)).toEqual(['Dok']);
    });

    it('sorts newest, oldest and title_asc deterministically', async () => {
      await mkDoc('b-tengah', new Date('2026-12-16T02:00:00.000Z'));
      await mkDoc('C-baru', new Date('2026-12-17T02:00:00.000Z'));
      await mkDoc('a-lama', new Date('2026-12-15T02:00:00.000Z'));
      const order = async (sort: 'newest' | 'oldest' | 'title_asc') =>
        (await searchArchives({ sort })).items.map((i) => i.title);
      expect(await order('newest')).toEqual(['C-baru', 'b-tengah', 'a-lama']);
      expect(await order('oldest')).toEqual(['a-lama', 'b-tengah', 'C-baru']);
      expect(await order('title_asc')).toEqual(['a-lama', 'b-tengah', 'C-baru']);
    });

    it('clamps out-of-range pages to the last page and returns page 1 when empty', async () => {
      for (let i = 0; i < 25; i += 1) {
        await mkDoc(`Dok ${i}`, new Date(Date.UTC(2026, 11, 1, 0, i)));
      }
      const last = await searchArchives({ page: 99, pageSize: 10 });
      expect(last.page).toBe(3);
      expect(last.total).toBe(25);
      expect(last.items).toHaveLength(5);

      const mid = await searchArchives({ page: 2, pageSize: 10 });
      expect(mid.page).toBe(2);
      expect(mid.items).toHaveLength(10);

      const empty = await searchArchives({ q: 'tidak-ada', page: 5, pageSize: 100 });
      expect(empty).toEqual({ items: [], total: 0, page: 1, pageSize: 50 });
    });

    it('returns 401 when unauthenticated on GET /api/dashboard', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: unauthorizedResponse(),
      });
      const res = await dashboardRouteGet();
      expect(res.status).toBe(401);
    });

    it('returns zero counters and nulls on an empty database (AC-001.3)', async () => {
      const summary = await getDashboardSummary(new Date('2026-12-18T10:00:00.000Z'));
      expect(summary).toEqual({
        kpis: { totalLetters: 0, lettersThisMonth: 0, totalOtherDocuments: 0 },
        latestMasuk: null,
        latestKeluar: null,
        recentLetters: [],
        actionableDispositions: { totalActionable: 0, items: [] },
        latestBackup: null,
      });
    });

    it('scopes actionable dispositions by department for BAGIAN and shows all to staff', async () => {
      const [deptA] = await ctx.db
        .insert(departments)
        .values({ name: 'Bagian A', picName: 'PIC A' })
        .returning();
      const [deptB] = await ctx.db
        .insert(departments)
        .values({ name: 'Bagian B', picName: 'PIC B' })
        .returning();
      await mkLetter({ title: 'Surat Disposisi', letterNumber: 'D-1' });
      const [letter] = await ctx.db.select().from(letters);
      const [disp] = await ctx.db
        .insert(dispositions)
        .values({ letterId: letter.id, senderUserId: userId, instruction: 'Tindak lanjuti' })
        .returning();
      await ctx.db.insert(dispositionRecipients).values([
        { dispositionId: disp.id, departmentId: deptA.id, status: 'BELUM_DIBACA' },
        { dispositionId: disp.id, departmentId: deptB.id, status: 'DIPROSES' },
      ]);
      const now = new Date('2026-12-18T10:00:00.000Z');
      const mkUser = (role: SessionUser['role'], departmentId: string | null): SessionUser => ({
        ...STAF_TU_USER,
        role,
        departmentId,
      });

      const a = await getDashboardSummary(mkUser('BAGIAN', deptA.id), now);
      expect(a.actionableDispositions.totalActionable).toBe(1);
      expect(a.actionableDispositions.items.map((i) => i.departmentId)).toEqual([deptA.id]);

      const none = await getDashboardSummary(mkUser('BAGIAN', null), now);
      expect(none.actionableDispositions).toEqual({ totalActionable: 0, items: [] });

      for (const role of ['STAF_TU', 'PIMPINAN'] as const) {
        const all = await getDashboardSummary(mkUser(role, null), now);
        expect(all.actionableDispositions.totalActionable).toBe(2);
        expect(all.actionableDispositions.items.map((i) => i.departmentId).sort()).toEqual(
          [deptA.id, deptB.id].sort()
        );
      }
    });

    it('counts KPIs against Jakarta month bounds and ignores soft-deleted rows', async () => {
      // 2026-11-30T17:00Z is the first instant of December in Jakarta.
      await mkLetter({ title: 'Des awal', recordedAt: new Date('2026-11-30T17:00:00.000Z') });
      await mkLetter({ title: 'Nov akhir', recordedAt: new Date('2026-11-30T16:59:59.999Z') });
      await mkLetter({
        title: 'Jan awal',
        letterType: 'KELUAR',
        recordedAt: new Date('2026-12-31T17:00:00.000Z'),
      });
      await mkLetter({ title: 'Hapus', deletedAt: new Date(), recordedAt: new Date('2026-12-10T00:00:00.000Z') });
      await mkDoc('Dok', new Date('2026-12-10T00:00:00.000Z'));
      await ctx.db.insert(backupJobs).values({
        triggerType: 'MANUAL',
        status: 'BERHASIL',
        totalFiles: 12,
        totalSizeBytes: 5242880,
        startedAt: new Date('2026-12-17T19:00:00.000Z'),
        finishedAt: new Date('2026-12-17T19:01:30.000Z'),
      });

      const s = await getDashboardSummary(new Date('2026-12-18T10:00:00.000Z'));
      expect(s.kpis).toEqual({
        totalLetters: 3,
        lettersThisMonth: 1,
        totalOtherDocuments: 1,
      });
      expect(s.latestMasuk?.title).toBe('Des awal');
      expect(s.latestKeluar?.title).toBe('Jan awal');
      expect(s.recentLetters.map((l) => l.title)).toEqual(['Jan awal', 'Des awal', 'Nov akhir']);
      expect(s.recentLetters[0]?.recordedAt).toBe('2026-12-31T17:00:00.000Z');
      expect(s.latestBackup).toMatchObject({
        status: 'BERHASIL',
        totalFiles: 12,
        totalSizeBytes: 5242880,
        errorMessage: null,
        startedAt: '2026-12-17T19:00:00.000Z',
        finishedAt: '2026-12-17T19:01:30.000Z',
      });
      await ctx.db.delete(backupJobs);
    });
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
