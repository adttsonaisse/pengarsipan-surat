import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import ExcelJS from 'exceljs';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockDbSelect = vi.fn();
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
    transaction: (...args: unknown[]) => mockDbTransaction(...args),
  },
}));

import {
  computeAggregatedDispositionStatus,
  createLetterSchema,
  listLetters,
  updateLetterSchema,
} from '@/lib/archive/letters';
import { buildLettersExcelBuffer } from '@/lib/archive/excel-export';
import { GET as listLettersGet, POST as createLetterPost } from '@/app/api/letters/route';
import {
  DELETE as deleteLetterRoute,
  GET as getLetterRoute,
  PATCH as patchLetterRoute,
} from '@/app/api/letters/[id]/route';
import { GET as exportLettersGet } from '@/app/api/letters/export/route';

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina Setiawati',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf Tata Usaha',
  role: 'STAF_TU',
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

const LETTER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CATEGORY_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const CATEGORY_ID_2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FILE_ASSET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FILE_ASSET_ID_2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function makeJsonRequest(url: string, method: 'POST' | 'PATCH', body: unknown): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function forbiddenResponse() {
  return new Response(
    JSON.stringify({ error: 'Anda tidak memiliki akses ke fitur ini' }),
    { status: 403 }
  );
}

function unauthorizedResponse() {
  return new Response(
    JSON.stringify({ error: 'Sesi tidak valid atau telah berakhir' }),
    { status: 401 }
  );
}

describe('letters validation & disposition status', () => {
  it('requires all mandatory PRD FR-007 fields', () => {
    const parsed = createLetterSchema.safeParse({ letterType: 'MASUK', letterNumber: '' });
    expect(parsed.success).toBe(false);
  });

  it('validates valid calendar dates and strips client-sent recordedAt', () => {
    const invalidDate = createLetterSchema.safeParse({
      letterType: 'MASUK',
      letterNumber: '112/SM/XII/2026',
      title: 'Undangan Rapat',
      categoryId: CATEGORY_ID,
      senderOrRecipient: 'Sekretariat Daerah',
      letterDate: '2026-02-30',
      fileAssetId: FILE_ASSET_ID,
    });
    expect(invalidDate.success).toBe(false);

    const validParsed = createLetterSchema.safeParse({
      letterType: 'MASUK',
      letterNumber: '  112/SM/XII/2026  ',
      title: '  Undangan Rapat  ',
      categoryId: CATEGORY_ID,
      senderOrRecipient: '  Sekretariat Daerah  ',
      letterDate: '2026-12-15',
      recordedAt: '1999-01-01T00:00:00.000Z',
      notes: '   ',
      fileAssetId: FILE_ASSET_ID,
    });

    expect(validParsed.success).toBe(true);
    if (validParsed.success) {
      expect(validParsed.data).toEqual({
        letterType: 'MASUK',
        letterNumber: '112/SM/XII/2026',
        title: 'Undangan Rapat',
        categoryId: CATEGORY_ID,
        senderOrRecipient: 'Sekretariat Daerah',
        letterDate: '2026-12-15',
        notes: null,
        fileAssetId: FILE_ASSET_ID,
      });
      expect('recordedAt' in validParsed.data).toBe(false);
    }
  });

  it('strips recordedAt from updateLetterSchema and rejects empty update payloads', () => {
    const tamperOnly = updateLetterSchema.safeParse({
      recordedAt: '1999-01-01T00:00:00.000Z',
    });
    expect(tamperOnly.success).toBe(false);

    const withEditableField = updateLetterSchema.safeParse({
      title: 'Judul Diperbarui',
      recordedAt: '1999-01-01T00:00:00.000Z',
    });
    expect(withEditableField.success).toBe(true);
    if (withEditableField.success) {
      expect(withEditableField.data).toEqual({ title: 'Judul Diperbarui' });
      expect('recordedAt' in withEditableField.data).toBe(false);
    }
  });

  it('computes aggregated disposition status per FR-015 rules', () => {
    expect(computeAggregatedDispositionStatus([])).toBe('BELUM_DIDISPOSISI');
    expect(computeAggregatedDispositionStatus(['SELESAI', 'SELESAI'])).toBe('SELESAI');
    expect(computeAggregatedDispositionStatus(['DIPROSES', 'SELESAI'])).toBe('DIPROSES');
    expect(computeAggregatedDispositionStatus(['BELUM_DIBACA', 'SELESAI'])).toBe('BELUM_DIBACA');
    expect(computeAggregatedDispositionStatus(['BELUM_DIBACA', 'DIPROSES'])).toBe('BELUM_DIBACA');
  });
});

describe('buildLettersExcelBuffer', () => {
  it('generates valid .xlsx with all 10 PRD FR-010 columns and Indonesian characters', async () => {
    const buf = await buildLettersExcelBuffer([
      {
        letterNumber: '112/SM/XII/2026',
        letterType: 'MASUK',
        title: 'Undangan Rapat Koordinasi — Evaluasi Tahunan',
        categoryName: 'Undangan',
        senderOrRecipient: 'Sekretariat Daerah',
        letterDate: '2026-12-15',
        recordedAt: '2026-12-16 09:30',
        dispositionStatus: 'Belum dibaca',
        notes: 'Hadir tepat waktu',
        fileFormat: 'PDF',
      },
      {
        letterNumber: '045/SK/XII/2026',
        letterType: 'KELUAR',
        title: 'Surat Tugas Pengawasan',
        categoryName: 'Surat Tugas',
        senderOrRecipient: 'Inspektorat Wilayah',
        letterDate: '2026-12-17',
        recordedAt: '2026-12-17 14:15',
        dispositionStatus: 'Belum didisposisi',
        notes: null,
        fileFormat: 'JPG',
      },
    ]);
    const wb = new ExcelJS.Workbook();
    expect(Buffer.isBuffer(buf)).toBe(true);
    await wb.xlsx.load(Uint8Array.from(buf).buffer);
    const sheet = wb.getWorksheet('Arsip Surat');
    expect(sheet).toBeDefined();
    expect(sheet!.getRow(1).values).toEqual([
      undefined,
      'Nomor Surat',
      'Jenis Surat',
      'Judul / Perihal',
      'Kategori',
      'Pengirim/Tujuan',
      'Tanggal Surat',
      'Tanggal Rekam',
      'Status Disposisi',
      'Keterangan',
      'Format File',
    ]);
    expect(sheet!.getRow(2).getCell(1).value).toBe('112/SM/XII/2026');
    expect(sheet!.getRow(2).getCell(2).value).toBe('Surat Masuk');
    expect(sheet!.getRow(2).getCell(3).value).toBe(
      'Undangan Rapat Koordinasi — Evaluasi Tahunan'
    );
    expect(sheet!.getRow(3).getCell(2).value).toBe('Surat Keluar');
    expect(sheet!.getRow(3).getCell(9).value).toBe('-');
  });
});

describe('Letters & Export API Routes', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbTransaction.mockReset();
  });

  describe('RBAC & Auth guards', () => {
    it('returns 401 when unauthenticated on list, create, detail, patch, delete, export', async () => {
      for (let i = 0; i < 6; i++) {
        mockRequireApiSession.mockResolvedValueOnce({ response: unauthorizedResponse() });
      }

      const r1 = await listLettersGet(new NextRequest('http://localhost:3000/api/letters'));
      const r2 = await createLetterPost(
        makeJsonRequest('http://localhost:3000/api/letters', 'POST', {})
      );
      const r3 = await getLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      const r4 = await patchLetterRoute(
        makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {}),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      const r5 = await deleteLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      const r6 = await exportLettersGet(
        new NextRequest('http://localhost:3000/api/letters/export')
      );

      expect([r1.status, r2.status, r3.status, r4.status, r5.status, r6.status]).toEqual([
        401, 401, 401, 401, 401, 401,
      ]);
    });

    it('enforces RBAC: PIMPINAN cannot create/edit/delete (403) and BAGIAN cannot export or write (403)', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ response: forbiddenResponse() });
      const pimpinanCreate = await createLetterPost(
        makeJsonRequest('http://localhost:3000/api/letters', 'POST', {})
      );
      expect(pimpinanCreate.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith(['ADMIN', 'STAF_TU']);

      mockRequireApiSession.mockResolvedValueOnce({ response: forbiddenResponse() });
      const pimpinanPatch = await patchLetterRoute(
        makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {
          title: 'Edit',
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(pimpinanPatch.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith(['ADMIN', 'STAF_TU']);

      mockRequireApiSession.mockResolvedValueOnce({ response: forbiddenResponse() });
      const pimpinanDelete = await deleteLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(pimpinanDelete.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith(['ADMIN', 'STAF_TU']);

      mockRequireApiSession.mockResolvedValueOnce({ response: forbiddenResponse() });
      const bagianExport = await exportLettersGet(
        new NextRequest('http://localhost:3000/api/letters/export?letterType=MASUK')
      );
      expect(bagianExport.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith([
        'ADMIN',
        'STAF_TU',
        'PIMPINAN',
      ]);

      mockRequireApiSession.mockResolvedValueOnce({ user: PIMPINAN_USER });
      const exportChain = {
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    letterType: 'MASUK',
                    letterNumber: '100/SM/XII/2026',
                    title: 'Surat Resmi Pimpinan',
                    categoryId: CATEGORY_ID,
                    categoryName: 'Undangan',
                    senderOrRecipient: 'Gubernur',
                    letterDate: '2026-12-15',
                    recordedAt: new Date('2026-12-16T02:30:00.000Z'),
                    notes: null,
                    fileAssetId: FILE_ASSET_ID,
                    originalFilename: 'surat.pdf',
                    mimeType: 'application/pdf',
                    originalSizeBytes: 1000,
                    storedSizeBytes: 500,
                    isCompressed: true,
                  },
                ]),
              }),
            }),
          }),
        }),
      };
      mockDbSelect.mockReturnValueOnce(exportChain);
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              { letterId: LETTER_ID, status: 'DIPROSES' },
            ]),
          }),
        }),
      });

      const pimpinanExport = await exportLettersGet(
        new NextRequest('http://localhost:3000/api/letters/export?letterType=MASUK')
      );
      expect(pimpinanExport.status).toBe(200);
      expect(pimpinanExport.headers.get('content-type')).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    });
  });

  describe('GET /api/letters', () => {
    it('returns paginated non-deleted letters with independent tab counts and disposition status', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      // Query 1: tab counts
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            groupBy: vi.fn().mockResolvedValue([
              { letterType: 'MASUK', count: 12 },
              { letterType: 'KELUAR', count: 5 },
            ]),
          }),
        }),
      });

      // Query 2: filtered total
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });

      // Query 3: paginated rows
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockResolvedValue([
                      {
                        id: LETTER_ID,
                        letterType: 'MASUK',
                        letterNumber: '112/SM/XII/2026',
                        title: 'Undangan Rapat',
                        categoryId: CATEGORY_ID,
                        categoryName: 'Undangan',
                        senderOrRecipient: 'Sekda',
                        letterDate: '2026-12-15',
                        recordedAt: new Date('2026-12-16T02:30:00.000Z'),
                        notes: 'Hadir',
                        fileAssetId: FILE_ASSET_ID,
                        originalFilename: 'undangan.pdf',
                        mimeType: 'application/pdf',
                        originalSizeBytes: 2048,
                        storedSizeBytes: 1024,
                        isCompressed: true,
                      },
                    ]),
                  }),
                }),
              }),
            }),
          }),
        }),
      });

      // Query 4: disposition recipient statuses
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              { letterId: LETTER_ID, status: 'BELUM_DIBACA' },
              { letterId: LETTER_ID, status: 'SELESAI' },
            ]),
          }),
        }),
      });

      const res = await listLettersGet(
        new NextRequest('http://localhost:3000/api/letters?letterType=MASUK&q=Undangan')
      );
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        items: [
          {
            id: LETTER_ID,
            letterType: 'MASUK',
            letterNumber: '112/SM/XII/2026',
            title: 'Undangan Rapat',
            categoryId: CATEGORY_ID,
            categoryName: 'Undangan',
            senderOrRecipient: 'Sekda',
            letterDate: '2026-12-15',
            recordedAt: '2026-12-16T02:30:00.000Z',
            notes: 'Hadir',
            fileAsset: {
              id: FILE_ASSET_ID,
              originalFilename: 'undangan.pdf',
              mimeType: 'application/pdf',
              originalSizeBytes: 2048,
              storedSizeBytes: 1024,
              isCompressed: true,
            },
            dispositionStatus: 'BELUM_DIBACA',
          },
        ],
        total: 1,
        counts: { masuk: 12, keluar: 5 },
        page: 1,
        pageSize: 7,
      });
    });

    it('returns 400 on invalid query parameters', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const res = await listLettersGet(
        new NextRequest('http://localhost:3000/api/letters?letterType=INVALID')
      );
      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/letters', () => {
    it('returns 409 when attempting to reuse an already-attached fileAssetId', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const txUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ id: FILE_ASSET_ID }]),
          }),
        }),
      });
      const txInsert = vi.fn();

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ update: txUpdate, select: txSelect, insert: txInsert })
      );

      const res = await createLetterPost(
        makeJsonRequest('http://localhost:3000/api/letters', 'POST', {
          letterType: 'MASUK',
          letterNumber: '112/SM/XII/2026',
          title: 'Undangan Rapat',
          categoryId: CATEGORY_ID,
          senderOrRecipient: 'Sekda',
          letterDate: '2026-12-15',
          fileAssetId: FILE_ASSET_ID,
        })
      );

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error: 'File sudah terlampir pada arsip lain',
      });
      expect(txInsert).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('returns 404 when fileAssetId does not exist', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const txUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([]),
          }),
        }),
      });
      const txSelect = vi.fn().mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ update: txUpdate, select: txSelect, insert: vi.fn() })
      );

      const res = await createLetterPost(
        makeJsonRequest('http://localhost:3000/api/letters', 'POST', {
          letterType: 'MASUK',
          letterNumber: '112/SM/XII/2026',
          title: 'Undangan Rapat',
          categoryId: CATEGORY_ID,
          senderOrRecipient: 'Sekda',
          letterDate: '2026-12-15',
          fileAssetId: FILE_ASSET_ID,
        })
      );

      expect(res.status).toBe(404);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('attaches PENDING file, ignores client recordedAt, warns on duplicate letterNumber/year, and logs LETTER_CREATED in tx', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const serverNow = new Date('2026-12-18T03:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(serverNow);

      try {
        const txUpdate = vi.fn().mockReturnValue({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: FILE_ASSET_ID,
                  originalFilename: 'surat.pdf',
                  mimeType: 'application/pdf',
                  originalSizeBytes: 5000,
                  storedSizeBytes: 2500,
                  isCompressed: true,
                },
              ]),
            }),
          }),
        });

        const txSelect = vi
          .fn()
          // Category lookup
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: CATEGORY_ID, name: 'Undangan' }]),
              }),
            }),
          })
          // Duplicate number/year check
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: 'existing-letter-id' }]),
              }),
            }),
          })
          // Creator name lookup
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ fullName: STAF_TU_USER.fullName }]),
              }),
            }),
          });

        const insertValues = vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([
            {
              id: LETTER_ID,
              letterType: 'MASUK',
              letterNumber: '112/SM/XII/2026',
              title: 'Undangan Rapat',
              categoryId: CATEGORY_ID,
              senderOrRecipient: 'Sekda',
              letterDate: '2026-12-15',
              recordedAt: serverNow,
              notes: 'Catatan penting',
              fileAssetId: FILE_ASSET_ID,
              createdBy: STAF_TU_USER.id,
              updatedAt: serverNow,
              deletedAt: null,
            },
          ]),
        });
        const txInsert = vi.fn().mockReturnValue({ values: insertValues });
        const tx = { update: txUpdate, select: txSelect, insert: txInsert };

        mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

        const res = await createLetterPost(
          makeJsonRequest('http://localhost:3000/api/letters', 'POST', {
            letterType: 'MASUK',
            letterNumber: ' 112/SM/XII/2026 ',
            title: 'Undangan Rapat',
            categoryId: CATEGORY_ID,
            senderOrRecipient: 'Sekda',
            letterDate: '2026-12-15',
            recordedAt: '2000-01-01T00:00:00.000Z',
            notes: 'Catatan penting',
            fileAssetId: FILE_ASSET_ID,
          })
        );

        expect(res.status).toBe(201);
        const body = await res.json();
        expect(body.duplicateWarning).toContain('112/SM/XII/2026');
        expect(body.letter.recordedAt).toBe(serverNow.toISOString());
        expect(insertValues).toHaveBeenCalledWith(
          expect.objectContaining({
            recordedAt: serverNow,
            createdBy: STAF_TU_USER.id,
            letterNumber: '112/SM/XII/2026',
          })
        );
        expect(mockRecordAuditLog).toHaveBeenCalledWith(
          expect.objectContaining({
            actorUserId: STAF_TU_USER.id,
            action: 'LETTER_CREATED',
            entityType: 'letter',
            entityId: LETTER_ID,
          }),
          tx
        );
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('GET, PATCH, DELETE /api/letters/[id]', () => {
    it('returns 400 on malformed UUID', async () => {
      mockRequireApiSession.mockResolvedValue({ user: STAF_TU_USER });

      const rGet = await getLetterRoute(
        new NextRequest('http://localhost:3000/api/letters/not-a-uuid'),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );
      const rPatch = await patchLetterRoute(
        makeJsonRequest('http://localhost:3000/api/letters/not-a-uuid', 'PATCH', {
          title: 'Baru',
        }),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );
      const rDel = await deleteLetterRoute(
        new NextRequest('http://localhost:3000/api/letters/not-a-uuid', {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: 'not-a-uuid' }) }
      );

      expect([rGet.status, rPatch.status, rDel.status]).toEqual([400, 400, 400]);
    });

    it('returns 404 on GET when letter does not exist or is soft-deleted', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockDbSelect.mockReturnValueOnce({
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
      });

      const res = await getLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(res.status).toBe(404);
    });

    it('preserves recordedAt immutability on PATCH, swaps fileAssetId cleanly, and logs LETTER_UPDATED', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const originalRecordedAt = new Date('2026-12-10T08:00:00.000Z');
      const updatedAt = new Date('2026-12-18T04:00:00.000Z');
      vi.useFakeTimers();
      vi.setSystemTime(updatedAt);

      try {
        const setCalls: Array<Record<string, unknown>> = [];

        const forLock = vi.fn().mockResolvedValue([
          {
            id: LETTER_ID,
            letterType: 'MASUK',
            letterNumber: '112/SM/XII/2026',
            title: 'Judul Lama',
            categoryId: CATEGORY_ID,
            senderOrRecipient: 'Sekda',
            letterDate: '2026-12-15',
            recordedAt: originalRecordedAt,
            notes: null,
            fileAssetId: FILE_ASSET_ID,
            createdBy: STAF_TU_USER.id,
            updatedAt: originalRecordedAt,
            deletedAt: null,
          },
        ]);

        const txUpdate = vi
          .fn()
          // 1: attach new PENDING fileAssetId
          .mockImplementationOnce(() => ({
            set: (val: Record<string, unknown>) => {
              setCalls.push(val);
              return {
                where: vi.fn().mockReturnValue({
                  returning: vi.fn().mockResolvedValue([{ id: FILE_ASSET_ID_2 }]),
                }),
              };
            },
          }))
          // 2: update letters row with CAS guard
          .mockImplementationOnce(() => ({
            set: (val: Record<string, unknown>) => {
              setCalls.push(val);
              return {
                where: vi.fn().mockReturnValue({
                  returning: vi.fn().mockResolvedValue([{ id: LETTER_ID }]),
                }),
              };
            },
          }))
          // 3: mark old fileAssetId ORPHANED after letter update succeeds
          .mockImplementationOnce(() => ({
            set: (val: Record<string, unknown>) => {
              setCalls.push(val);
              return {
                where: vi.fn().mockResolvedValue(undefined),
              };
            },
          }));

        const txSelect = vi
          .fn()
          // 1: existing letter lookup (FOR UPDATE)
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({
                  for: forLock,
                }),
              }),
            }),
          })
          // 2: category check
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: CATEGORY_ID_2 }]),
              }),
            }),
          })
          // 3: getLetterDetail inside tx
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  innerJoin: vi.fn().mockReturnValue({
                    where: vi.fn().mockReturnValue({
                      limit: vi.fn().mockResolvedValue([
                        {
                          id: LETTER_ID,
                          letterType: 'MASUK',
                          letterNumber: '112/SM/XII/2026',
                          title: 'Judul Baru',
                          categoryId: CATEGORY_ID_2,
                          categoryName: 'Nota Dinas',
                          senderOrRecipient: 'Sekda',
                          letterDate: '2026-12-15',
                          recordedAt: originalRecordedAt,
                          notes: null,
                          fileAssetId: FILE_ASSET_ID_2,
                          originalFilename: 'revisi.pdf',
                          mimeType: 'application/pdf',
                          originalSizeBytes: 3000,
                          storedSizeBytes: 1500,
                          isCompressed: true,
                          createdBy: STAF_TU_USER.id,
                          createdByName: STAF_TU_USER.fullName,
                          updatedAt,
                        },
                      ]),
                    }),
                  }),
                }),
              }),
            }),
          })
          // 4: disposition statuses for detail
          .mockReturnValueOnce({
            from: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockResolvedValue([]),
              }),
            }),
          });

        const tx = { update: txUpdate, select: txSelect };
        mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

        const res = await patchLetterRoute(
          makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {
            title: 'Judul Baru',
            categoryId: CATEGORY_ID_2,
            fileAssetId: FILE_ASSET_ID_2,
            recordedAt: '1990-05-05T00:00:00.000Z',
          }),
          { params: Promise.resolve({ id: LETTER_ID }) }
        );

        expect(res.status).toBe(200);
        expect(forLock).toHaveBeenCalledWith('update');
        const body = await res.json();
        expect(body.letter.recordedAt).toBe(originalRecordedAt.toISOString());
        expect(setCalls[0]).toEqual({ status: 'ATTACHED' });
        expect(setCalls[1]).toEqual({
          title: 'Judul Baru',
          categoryId: CATEGORY_ID_2,
          fileAssetId: FILE_ASSET_ID_2,
          updatedAt,
        });
        expect('recordedAt' in setCalls[1]).toBe(false);
        expect(setCalls[2]).toEqual({ status: 'ORPHANED' });
        expect(mockRecordAuditLog).toHaveBeenCalledWith(
          expect.objectContaining({
            actorUserId: STAF_TU_USER.id,
            action: 'LETTER_UPDATED',
            entityType: 'letter',
            entityId: LETTER_ID,
          }),
          tx
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('soft-deletes letter atomically and logs LETTER_DELETED, returning 404 if already deleted', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const txUpdate = vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([
              {
                id: LETTER_ID,
                letterType: 'MASUK',
                letterNumber: '112/SM/XII/2026',
                title: 'Undangan',
              },
            ]),
          }),
        }),
      });
      const tx = { update: txUpdate };
      mockDbTransaction.mockImplementationOnce(async (cb) => cb(tx));

      const okRes = await deleteLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({ ok: true, id: LETTER_ID });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: STAF_TU_USER.id,
          action: 'LETTER_DELETED',
          entityType: 'letter',
          entityId: LETTER_ID,
        }),
        tx
      );

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        })
      );

      const alreadyDeletedRes = await deleteLetterRoute(
        new NextRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(alreadyDeletedRes.status).toBe(404);
    });

    it('returns 409 on PATCH when new fileAssetId is already attached, and allows keeping unchanged fileAssetId', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const originalRecordedAt = new Date('2026-12-10T08:00:00.000Z');

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({
          select: vi
            .fn()
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    for: vi.fn().mockResolvedValue([
                      {
                        id: LETTER_ID,
                        fileAssetId: FILE_ASSET_ID,
                      },
                    ]),
                  }),
                }),
              }),
            })
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([{ id: FILE_ASSET_ID_2 }]),
                }),
              }),
            }),
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        })
      );

      const conflictRes = await patchLetterRoute(
        makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {
          fileAssetId: FILE_ASSET_ID_2,
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(conflictRes.status).toBe(409);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const txUpdateSame = vi.fn().mockReturnValueOnce({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue([{ id: LETTER_ID }]),
          }),
        }),
      });
      const txSelectSame = vi
        .fn()
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                for: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    fileAssetId: FILE_ASSET_ID,
                  },
                ]),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                innerJoin: vi.fn().mockReturnValue({
                  where: vi.fn().mockReturnValue({
                    limit: vi.fn().mockResolvedValue([
                      {
                        id: LETTER_ID,
                        letterType: 'MASUK',
                        letterNumber: '112/SM/XII/2026',
                        title: 'Tetap Sama',
                        categoryId: CATEGORY_ID,
                        categoryName: 'Undangan',
                        senderOrRecipient: 'Sekda',
                        letterDate: '2026-12-15',
                        recordedAt: originalRecordedAt,
                        notes: null,
                        fileAssetId: FILE_ASSET_ID,
                        originalFilename: 'surat.pdf',
                        mimeType: 'application/pdf',
                        originalSizeBytes: 2048,
                        storedSizeBytes: 1024,
                        isCompressed: true,
                        createdBy: STAF_TU_USER.id,
                        createdByName: STAF_TU_USER.fullName,
                        updatedAt: new Date(),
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
              where: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelectSame, update: txUpdateSame })
      );

      const sameFileRes = await patchLetterRoute(
        makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {
          title: 'Tetap Sama',
          fileAssetId: FILE_ASSET_ID,
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );
      expect(sameFileRes.status).toBe(200);
      expect(txUpdateSame).toHaveBeenCalledTimes(1);
    });

    it('returns 409 and avoids orphaning old asset when concurrent PATCH changes fileAssetId before update', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const txUpdateConcurrent = vi
        .fn()
        // 1: attach new PENDING fileAssetId succeeds
        .mockReturnValueOnce({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([
                {
                  id: FILE_ASSET_ID_2,
                  originalFilename: 'baru.pdf',
                  mimeType: 'application/pdf',
                  originalSizeBytes: 1000,
                  storedSizeBytes: 800,
                  isCompressed: true,
                },
              ]),
            }),
          }),
        })
        // 2: guarded UPDATE letters returns [] because file_asset_id changed concurrently
        .mockReturnValueOnce({
          set: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              returning: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      const txSelectConcurrent = vi
        .fn()
        // 1: initial locked read
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockReturnValue({
                for: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    fileAssetId: FILE_ASSET_ID,
                  },
                ]),
              }),
            }),
          }),
        })
        // 2: check if non-deleted letter still exists after CAS miss
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([{ id: LETTER_ID }]),
            }),
          }),
        });

      mockDbTransaction.mockImplementationOnce(async (cb) =>
        cb({ select: txSelectConcurrent, update: txUpdateConcurrent })
      );

      const res = await patchLetterRoute(
        makeJsonRequest(`http://localhost:3000/api/letters/${LETTER_ID}`, 'PATCH', {
          fileAssetId: FILE_ASSET_ID_2,
        }),
        { params: Promise.resolve({ id: LETTER_ID }) }
      );

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({
        error:
          'Lampiran surat telah diubah oleh permintaan lain, silakan muat ulang',
      });
      expect(txUpdateConcurrent).toHaveBeenCalledTimes(2);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/letters/export', () => {
    it('returns 400 "Tidak ada data untuk diekspor" when 0 rows match active filters', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        }),
      });

      const res = await exportLettersGet(
        new NextRequest('http://localhost:3000/api/letters/export?letterType=KELUAR')
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'Tidak ada data untuk diekspor',
      });
    });

    it('streams .xlsx attachment with expected headers and filename for matching rows', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockResolvedValue([
                  {
                    id: LETTER_ID,
                    letterType: 'KELUAR',
                    letterNumber: '099/SK/XII/2026',
                    title: 'Surat Edaran Cuti Bersama',
                    categoryId: CATEGORY_ID,
                    categoryName: 'Surat Edaran',
                    senderOrRecipient: 'Seluruh Bagian',
                    letterDate: '2026-12-18',
                    recordedAt: new Date('2026-12-18T02:30:00.000Z'),
                    notes: 'Arsipkan',
                    fileAssetId: FILE_ASSET_ID,
                    originalFilename: 'edaran.pdf',
                    mimeType: 'application/pdf',
                    originalSizeBytes: 1200,
                    storedSizeBytes: 900,
                    isCompressed: true,
                  },
                ]),
              }),
            }),
          }),
        }),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([]),
          }),
        }),
      });

      const res = await exportLettersGet(
        new NextRequest('http://localhost:3000/api/letters/export?letterType=KELUAR')
      );

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      expect(res.headers.get('content-disposition')).toMatch(
        /^attachment; filename="arsip-surat-keluar-\d{8}\.xlsx"$/
      );

      const exportedAb = await res.arrayBuffer();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(exportedAb);
      const sheet = wb.getWorksheet('Arsip Surat');
      expect(sheet).toBeDefined();
      expect(sheet!.getRow(2).getCell(1).value).toBe('099/SK/XII/2026');
      expect(sheet!.getRow(2).getCell(2).value).toBe('Surat Keluar');
      expect(sheet!.getRow(2).getCell(8).value).toBe('Belum didisposisi');
      expect(sheet!.getRow(2).getCell(10).value).toBe('PDF');
    });
  });
});

describe('listLetters page clamping', () => {
  beforeEach(() => {
    mockDbSelect.mockReset();
  });

  function queueSelects(total: number) {
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          groupBy: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: total }]),
      }),
    });
    const offset = vi.fn().mockResolvedValue([]);
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              orderBy: vi.fn().mockReturnValue({
                limit: vi.fn().mockReturnValue({ offset }),
              }),
            }),
          }),
        }),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        innerJoin: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    return offset;
  }

  it('clamps a page beyond totalPages to the last page', async () => {
    const offset = queueSelects(25);
    const result = await listLetters({ letterType: 'MASUK', page: 99, pageSize: 10 });
    expect(result.page).toBe(3);
    expect(offset).toHaveBeenCalledWith(20);
  });

  it('reports page 1 for an empty result set', async () => {
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          groupBy: vi.fn().mockResolvedValue([]),
        }),
      }),
    });
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: 0 }]),
      }),
    });
    const result = await listLetters({ letterType: 'MASUK', page: 7, pageSize: 10 });
    expect(result.page).toBe(1);
    expect(result.items).toEqual([]);
  });
});
