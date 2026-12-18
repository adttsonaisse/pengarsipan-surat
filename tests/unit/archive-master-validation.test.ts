import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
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
    transaction: (...args: unknown[]) => mockDbTransaction(...args),
  },
}));

import {
  DuplicateLabelError,
  parseNewLabelInput,
} from '@/lib/archive/categories';
import {
  DOCUMENT_TYPE_BADGE_PALETTE,
  getNextDocumentTypeBadgeColor,
} from '@/lib/archive/document-types';
import {
  GET as getLetterCategories,
  POST as postLetterCategory,
} from '@/app/api/letter-categories/route';
import {
  GET as getDocumentTypes,
  POST as postDocumentType,
} from '@/app/api/document-types/route';

const STAF_TU_USER: SessionUser = {
  id: '22222222-2222-4222-8222-222222222222',
  fullName: 'Rina Setiawati',
  email: 'rina.tu@instansi.go.id',
  jobTitle: 'Staf Tata Usaha',
  role: 'STAF_TU',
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

function mockSelectWhereLimit(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValueOnce({ from });
}

function mockSelectCount(count: number) {
  const from = vi.fn().mockResolvedValue([{ count }]);
  mockDbSelect.mockReturnValueOnce({ from });
}

function mockSelectListWithCount(rows: unknown[]) {
  const orderBy = vi.fn().mockResolvedValue(rows);
  const groupBy = vi.fn().mockReturnValue({ orderBy });
  const leftJoin = vi.fn().mockReturnValue({ groupBy });
  const from = vi.fn().mockReturnValue({ leftJoin });
  mockDbSelect.mockReturnValueOnce({ from });
}

function mockInsertReturning(rows: unknown[]) {
  const returning = vi.fn().mockResolvedValue(rows);
  const values = vi.fn().mockReturnValue({ returning });
  const txInsert = vi.fn().mockReturnValue({ values });
  const tx = { insert: txInsert };
  mockDbTransaction.mockImplementationOnce(
    async (cb: (txArg: typeof tx) => Promise<unknown>) => cb(tx)
  );
  return { tx, txInsert, values, returning };
}

function mockInsertReject(error: unknown) {
  const returning = vi.fn().mockRejectedValue(error);
  const values = vi.fn().mockReturnValue({ returning });
  const txInsert = vi.fn().mockReturnValue({ values });
  const tx = { insert: txInsert };
  mockDbTransaction.mockImplementationOnce(
    async (cb: (txArg: typeof tx) => Promise<unknown>) => cb(tx)
  );
}

function makeJsonPostRequest(url: string, body: unknown): NextRequest {
  return new NextRequest(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('parseNewLabelInput', () => {
  it('trims valid names, collapses internal whitespace, and produces normalized key', () => {
    expect(parseNewLabelInput('  Memo   Pimpinan ')).toEqual({
      name: 'Memo Pimpinan',
      normalizedName: 'memo pimpinan',
    });
  });

  it('rejects empty or whitespace-only names', () => {
    expect(() => parseNewLabelInput('')).toThrow();
    expect(() => parseNewLabelInput('   \t\n  ')).toThrow();
  });

  it('rejects names longer than 80 characters and accepts exactly 80 characters', () => {
    const exact80 = 'A'.repeat(80);
    expect(parseNewLabelInput(`  ${exact80}  `)).toEqual({
      name: exact80,
      normalizedName: 'a'.repeat(80),
    });

    const over80 = 'A'.repeat(81);
    expect(() => parseNewLabelInput(over80)).toThrow();
  });
});

describe('getNextDocumentTypeBadgeColor', () => {
  it('cycles deterministically through the 7 badge palette colors', () => {
    expect(DOCUMENT_TYPE_BADGE_PALETTE).toEqual([
      'indigo',
      'blue',
      'emerald',
      'amber',
      'purple',
      'rose',
      'teal',
    ]);

    const cycled = Array.from({ length: 9 }, (_, i) =>
      getNextDocumentTypeBadgeColor(i)
    );
    expect(cycled).toEqual([
      'indigo',
      'blue',
      'emerald',
      'amber',
      'purple',
      'rose',
      'teal',
      'indigo',
      'blue',
    ]);
  });
});

describe('Letter Categories & Document Types API Routes', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockDbTransaction.mockReset();
  });

  describe('GET /api/letter-categories', () => {
    it('returns 401 when unauthenticated', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(
          JSON.stringify({ error: 'Sesi tidak valid atau telah berakhir' }),
          { status: 401 }
        ),
      });

      const res = await getLetterCategories();
      expect(res.status).toBe(401);
      expect(mockRequireApiSession).toHaveBeenCalledWith();
    });

    it('returns categories ordered alphabetically with counts', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockSelectListWithCount([
        { id: 'cat-1', name: 'Nota Dinas', count: 3 },
        { id: 'cat-2', name: 'SK', count: 0 },
      ]);

      const res = await getLetterCategories();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        categories: [
          { id: 'cat-1', name: 'Nota Dinas', count: 3 },
          { id: 'cat-2', name: 'SK', count: 0 },
        ],
      });
    });
  });

  describe('POST /api/letter-categories', () => {
    it('returns 403 for BAGIAN role', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(
          JSON.stringify({ error: 'Anda tidak memiliki akses ke fitur ini' }),
          { status: 403 }
        ),
      });

      const res = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: 'Memo Pimpinan',
        })
      );

      expect(res.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN', 'STAF_TU']);
      expect(mockDbTransaction).not.toHaveBeenCalled();
      expect(mockDbInsert).not.toHaveBeenCalled();
    });

    it('returns 400 on invalid JSON, empty name, or name > 80 chars', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const invalidJsonRes = await postLetterCategory(
        new NextRequest('http://localhost:3000/api/letter-categories', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{broken-json',
        })
      );
      expect(invalidJsonRes.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const missingFieldRes = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {})
      );
      expect(missingFieldRes.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const emptyRes = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: '   ',
        })
      );
      expect(emptyRes.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const over80Res = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: 'X'.repeat(81),
        })
      );
      expect(over80Res.status).toBe(400);
      expect(mockDbTransaction).not.toHaveBeenCalled();
      expect(mockDbInsert).not.toHaveBeenCalled();
    });

    it('returns 409 "Kategori sudah ada" on pre-check duplicate', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([{ id: 'existing-cat-1' }]);

      const res = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: '  nota   DINAS ',
        })
      );

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: 'Kategori sudah ada' });
      expect(mockDbTransaction).not.toHaveBeenCalled();
      expect(mockDbInsert).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('returns 409 "Kategori sudah ada" when DB throws 23505 unique violation directly or via cause', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockInsertReject({ code: 'SQLITE_CONSTRAINT_UNIQUE' });

      const directErrRes = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: 'Nota Dinas',
        })
      );
      expect(directErrRes.status).toBe(409);
      expect(await directErrRes.json()).toEqual({ error: 'Kategori sudah ada' });

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockInsertReject({
        message: 'Failed query',
        cause: { code: 'SQLITE_CONSTRAINT_UNIQUE' },
      });

      const causeErrRes = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: 'Nota Dinas',
        })
      );
      expect(causeErrRes.status).toBe(409);
      expect(await causeErrRes.json()).toEqual({ error: 'Kategori sudah ada' });
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('creates category inside db.transaction, passes tx to recordAuditLog, and returns 201', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      const { tx, values } = mockInsertReturning([
        { id: 'cat-new-1', name: 'Memo Pimpinan' },
      ]);

      const res = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: '  Memo   Pimpinan ',
        })
      );

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        category: { id: 'cat-new-1', name: 'Memo Pimpinan' },
      });
      expect(mockDbTransaction).toHaveBeenCalledTimes(1);
      expect(mockDbInsert).not.toHaveBeenCalled();
      expect(values).toHaveBeenCalledWith({
        name: 'Memo Pimpinan',
        normalizedName: 'memo pimpinan',
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: STAF_TU_USER.id,
          action: 'LETTER_CATEGORY_CREATED',
          entityType: 'letter_category',
          entityId: 'cat-new-1',
        }),
        tx
      );
    });

    it('returns 500 when recordAuditLog fails inside db.transaction so insert rolls back', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockInsertReturning([{ id: 'cat-new-2', name: 'Memo Audit Fail' }]);
      mockRecordAuditLog.mockRejectedValueOnce(new Error('audit write failed'));

      const res = await postLetterCategory(
        makeJsonPostRequest('http://localhost:3000/api/letter-categories', {
          name: 'Memo Audit Fail',
        })
      );

      expect(res.status).toBe(500);
      expect(mockDbTransaction).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/document-types', () => {
    it('returns 401 when unauthenticated', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(
          JSON.stringify({ error: 'Sesi tidak valid atau telah berakhir' }),
          { status: 401 }
        ),
      });

      const res = await getDocumentTypes();
      expect(res.status).toBe(401);
      expect(mockRequireApiSession).toHaveBeenCalledWith();
    });

    it('returns document types with badgeColor and counts', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockSelectListWithCount([
        { id: 'dt-1', name: 'Laporan', badgeColor: 'blue', count: 5 },
        { id: 'dt-2', name: 'SOP', badgeColor: 'emerald', count: 0 },
      ]);

      const res = await getDocumentTypes();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        documentTypes: [
          { id: 'dt-1', name: 'Laporan', badgeColor: 'blue', count: 5 },
          { id: 'dt-2', name: 'SOP', badgeColor: 'emerald', count: 0 },
        ],
      });
    });
  });

  describe('POST /api/document-types', () => {
    it('returns 403 for BAGIAN role', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(
          JSON.stringify({ error: 'Anda tidak memiliki akses ke fitur ini' }),
          { status: 403 }
        ),
      });

      const res = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: 'Berita Acara',
        })
      );

      expect(res.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN', 'STAF_TU']);
      expect(mockDbTransaction).not.toHaveBeenCalled();
      expect(mockDbInsert).not.toHaveBeenCalled();
    });

    it('returns 409 "Jenis dokumen sudah ada" on pre-check or DB 23505', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([{ id: 'existing-dt-1' }]);

      const precheckRes = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: '  SOP ',
        })
      );
      expect(precheckRes.status).toBe(409);
      expect(await precheckRes.json()).toEqual({
        error: 'Jenis dokumen sudah ada',
      });

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockSelectCount(6);
      mockInsertReject({ cause: { code: 'SQLITE_CONSTRAINT_UNIQUE' } });

      const constraintRes = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: 'SOP',
        })
      );
      expect(constraintRes.status).toBe(409);
      expect(await constraintRes.json()).toEqual({
        error: 'Jenis dokumen sudah ada',
      });
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('assigns cycled badgeColor deterministically inside db.transaction, passes tx to recordAuditLog, and returns 201', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockSelectCount(6);
      const { tx, values } = mockInsertReturning([
        { id: 'dt-new-1', name: 'Berita Acara', badgeColor: 'teal' },
      ]);

      const res = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: '  Berita   Acara ',
        })
      );

      expect(res.status).toBe(201);
      expect(await res.json()).toEqual({
        documentType: {
          id: 'dt-new-1',
          name: 'Berita Acara',
          badgeColor: 'teal',
        },
      });
      expect(mockDbTransaction).toHaveBeenCalledTimes(1);
      expect(mockDbInsert).not.toHaveBeenCalled();
      expect(values).toHaveBeenCalledWith({
        name: 'Berita Acara',
        normalizedName: 'berita acara',
        badgeColor: 'teal',
      });
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: STAF_TU_USER.id,
          action: 'DOCUMENT_TYPE_CREATED',
          entityType: 'document_type',
          entityId: 'dt-new-1',
        }),
        tx
      );
    });

    it('returns 500 when recordAuditLog fails inside document-type transaction', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockSelectCount(6);
      mockInsertReturning([
        { id: 'dt-new-fail', name: 'Berita Audit Fail', badgeColor: 'teal' },
      ]);
      mockRecordAuditLog.mockRejectedValueOnce(new Error('audit write failed'));

      const res = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: 'Berita Audit Fail',
        })
      );

      expect(res.status).toBe(500);
      expect(mockDbTransaction).toHaveBeenCalledTimes(1);
    });

    it('wraps badgeColor back to indigo when existingCount equals palette length', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      mockSelectWhereLimit([]);
      mockSelectCount(7);
      const { values } = mockInsertReturning([
        { id: 'dt-new-2', name: 'Surat Kuasa', badgeColor: 'indigo' },
      ]);

      const res = await postDocumentType(
        makeJsonPostRequest('http://localhost:3000/api/document-types', {
          name: 'Surat Kuasa',
        })
      );

      expect(res.status).toBe(201);
      expect(values).toHaveBeenCalledWith({
        name: 'Surat Kuasa',
        normalizedName: 'surat kuasa',
        badgeColor: 'indigo',
      });
    });

    it('exports DuplicateLabelError as an Error subclass', () => {
      const err = new DuplicateLabelError('Kategori sudah ada');
      expect(err).toBeInstanceOf(Error);
      expect(err.message).toBe('Kategori sudah ada');
    });
  });
});
