import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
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
  getDocumentTypeBadgeStyle,
  shouldShowCreateOption,
  sortDocumentTypesForDisplay,
} from '@/components/archive/doc-type-matcher';
import {
  createOtherDocumentSchema,
  listOtherDocuments,
  parseOtherDocumentFilterParams,
  updateOtherDocumentSchema,
} from '@/lib/archive/other-documents';
import {
  GET as listDocumentsGet,
  POST as createDocumentPost,
} from '@/app/api/documents/route';
import {
  DELETE as deleteDocumentRoute,
  GET as getDocumentRoute,
  PATCH as patchDocumentRoute,
} from '@/app/api/documents/[id]/route';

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

const DOC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DOC_TYPE_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const DOC_TYPE_ID_2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const FILE_ASSET_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const FILE_ASSET_ID_2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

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

describe('creatable combobox matcher', () => {
  it('shows create option when query has no case-insensitive exact match', () => {
    expect(shouldShowCreateOption('Kajian Teknis', ['Proposal', 'Laporan'])).toBe(
      true
    );
    expect(shouldShowCreateOption('  proposal ', ['Proposal', 'Laporan'])).toBe(
      false
    );
    expect(
      shouldShowCreateOption('  notulen   internal ', ['Notulen Internal'])
    ).toBe(false);
    expect(shouldShowCreateOption('   ', ['Proposal'])).toBe(false);
  });

  it('orders standard seeded types first and resolves badge colors including slate fallback', () => {
    const ordered = sortDocumentTypesForDisplay([
      { name: 'Zebra' },
      { name: 'Lainnya' },
      { name: 'Proposal' },
      { name: 'Kajian Teknis' },
      { name: 'Laporan' },
    ]);
    expect(ordered.map((x) => x.name)).toEqual([
      'Proposal',
      'Laporan',
      'Lainnya',
      'Kajian Teknis',
      'Zebra',
    ]);

    expect(getDocumentTypeBadgeStyle('indigo').dotClass).toBe('bg-indigo-500');
    expect(getDocumentTypeBadgeStyle('slate').dotClass).toBe('bg-slate-500');
    expect(getDocumentTypeBadgeStyle('unknown-color').dotClass).toBe(
      'bg-slate-500'
    );
  });
});

describe('createOtherDocumentSchema & updateOtherDocumentSchema', () => {
  it('requires title, documentTypeId, and fileAssetId', () => {
    expect(createOtherDocumentSchema.safeParse({ title: 'SOP Baru' }).success).toBe(
      false
    );
    expect(
      createOtherDocumentSchema.safeParse({
        title: '   ',
        documentTypeId: DOC_TYPE_ID,
        fileAssetId: FILE_ASSET_ID,
      }).success
    ).toBe(false);
  });

  it('trims valid fields, normalizes blank notes to null, and strips client-sent recordedAt', () => {
    const parsed = createOtherDocumentSchema.safeParse({
      title: '  SOP Kearsipan Digital  ',
      documentTypeId: DOC_TYPE_ID,
      fileAssetId: FILE_ASSET_ID,
      notes: '   ',
      recordedAt: '1999-01-01T00:00:00.000Z',
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        title: 'SOP Kearsipan Digital',
        documentTypeId: DOC_TYPE_ID,
        fileAssetId: FILE_ASSET_ID,
        notes: null,
      });
      expect('recordedAt' in parsed.data).toBe(false);
    }
  });

  it('strips recordedAt from updateOtherDocumentSchema and rejects tamper-only updates', () => {
    const tamperOnly = updateOtherDocumentSchema.safeParse({
      recordedAt: '1999-01-01T00:00:00.000Z',
    });
    expect(tamperOnly.success).toBe(false);

    const validUpdate = updateOtherDocumentSchema.safeParse({
      title: '  Judul Baru  ',
      recordedAt: '1999-01-01T00:00:00.000Z',
    });
    expect(validUpdate.success).toBe(true);
    if (validUpdate.success) {
      expect(validUpdate.data).toEqual({ title: 'Judul Baru' });
      expect('recordedAt' in validUpdate.data).toBe(false);
    }
  });
});

describe('parseOtherDocumentFilterParams', () => {
  it('parses defaults and valid parameters and rejects invalid UUID/page values', () => {
    expect(parseOtherDocumentFilterParams(new URLSearchParams())).toEqual({
      q: undefined,
      documentTypeId: undefined,
      page: 1,
      pageSize: 7,
    });

    expect(
      parseOtherDocumentFilterParams(
        new URLSearchParams({
          q: '  100%_test  ',
          documentTypeId: DOC_TYPE_ID,
          page: '2',
          pageSize: '10',
        })
      )
    ).toEqual({
      q: '100%_test',
      documentTypeId: DOC_TYPE_ID,
      page: 2,
      pageSize: 10,
    });

    expect(
      parseOtherDocumentFilterParams(
        new URLSearchParams({ documentTypeId: 'ALL' })
      ).documentTypeId
    ).toBeUndefined();

    expect(() =>
      parseOtherDocumentFilterParams(
        new URLSearchParams({ documentTypeId: 'not-a-uuid' })
      )
    ).toThrow();
    expect(() =>
      parseOtherDocumentFilterParams(new URLSearchParams({ page: '0' }))
    ).toThrow();
    expect(() =>
      parseOtherDocumentFilterParams(new URLSearchParams({ pageSize: '101' }))
    ).toThrow();
  });
});

describe('Other Documents API Routes', () => {
  beforeEach(() => {
    mockRequireApiSession.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbTransaction.mockReset();
  });

  describe('RBAC & Auth guards', () => {
    it('returns 401 when unauthenticated across GET/POST/PATCH/DELETE endpoints', async () => {
      for (let i = 0; i < 5; i += 1) {
        mockRequireApiSession.mockResolvedValueOnce({
          response: unauthorizedResponse(),
        });
      }

      const r1 = await listDocumentsGet(
        new NextRequest('http://localhost:3000/api/documents')
      );
      const r2 = await createDocumentPost(
        makeJsonRequest('http://localhost:3000/api/documents', 'POST', {})
      );
      const r3 = await getDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      const r4 = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          {}
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      const r5 = await deleteDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: DOC_ID }) }
      );

      expect([r1.status, r2.status, r3.status, r4.status, r5.status]).toEqual([
        401, 401, 401, 401, 401,
      ]);
    });

    it('returns 403 for BAGIAN on POST, PATCH, and DELETE', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const rCreate = await createDocumentPost(
        makeJsonRequest('http://localhost:3000/api/documents', 'POST', {
          title: 'SOP Baru',
          documentTypeId: DOC_TYPE_ID,
          fileAssetId: FILE_ASSET_ID,
        })
      );
      expect(rCreate.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith([
        'ADMIN',
        'STAF_TU',
      ]);

      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const rPatch = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          { title: 'Edit' }
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(rPatch.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith([
        'ADMIN',
        'STAF_TU',
      ]);

      mockRequireApiSession.mockResolvedValueOnce({
        response: forbiddenResponse(),
      });
      const rDelete = await deleteDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(rDelete.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenLastCalledWith([
        'ADMIN',
        'STAF_TU',
      ]);
      expect(mockDbTransaction).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/documents', () => {
    it('allows authenticated BAGIAN user and returns items, total, totalAll, page, pageSize', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });

      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 12 }]),
        }),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([{ count: 1 }]),
        }),
      });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                orderBy: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    offset: vi.fn().mockResolvedValue([
                      {
                        id: DOC_ID,
                        title: 'Laporan Anggaran 100%_final\\v1',
                        documentTypeId: DOC_TYPE_ID,
                        documentTypeName: 'Laporan',
                        documentTypeBadgeColor: 'blue',
                        notes: null,
                        recordedAt: new Date('2026-12-17T03:00:00.000Z'),
                        fileAssetId: FILE_ASSET_ID,
                        originalFilename: 'laporan.pdf',
                        mimeType: 'application/pdf',
                        originalSizeBytes: 5000000,
                        storedSizeBytes: 1800000,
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

      const res = await listDocumentsGet(
        new NextRequest(
          `http://localhost:3000/api/documents?q=100%25_final&documentTypeId=${DOC_TYPE_ID}&page=1&pageSize=7`
        )
      );

      expect(res.status).toBe(200);
      expect(mockRequireApiSession).toHaveBeenCalledWith();
      const json = await res.json();
      expect(json).toEqual({
        items: [
          {
            id: DOC_ID,
            title: 'Laporan Anggaran 100%_final\\v1',
            documentTypeId: DOC_TYPE_ID,
            documentType: {
              id: DOC_TYPE_ID,
              name: 'Laporan',
              badgeColor: 'blue',
            },
            notes: null,
            recordedAt: '2026-12-17T03:00:00.000Z',
            fileAsset: {
              id: FILE_ASSET_ID,
              originalFilename: 'laporan.pdf',
              mimeType: 'application/pdf',
              originalSizeBytes: 5000000,
              storedSizeBytes: 1800000,
              isCompressed: true,
            },
          },
        ],
        total: 1,
        totalAll: 12,
        page: 1,
        pageSize: 7,
      });
    });

    it('returns 400 for invalid filter parameters', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      const res = await listDocumentsGet(
        new NextRequest(
          'http://localhost:3000/api/documents?documentTypeId=invalid-uuid'
        )
      );
      expect(res.status).toBe(400);
    });
  });

  describe('POST /api/documents', () => {
    it('returns 400 on invalid JSON or validation error', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const badJsonRes = await createDocumentPost(
        new NextRequest('http://localhost:3000/api/documents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: '{broken-json',
        })
      );
      expect(badJsonRes.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const invalidBodyRes = await createDocumentPost(
        makeJsonRequest('http://localhost:3000/api/documents', 'POST', {
          title: 'SOP Tanpa File',
        })
      );
      expect(invalidBodyRes.status).toBe(400);
    });

    it('returns 409 when reusing an already-attached fileAssetId', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
          select: vi.fn().mockReturnValue({
            from: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue([{ id: FILE_ASSET_ID }]),
              }),
            }),
          }),
        };
        return cb(tx);
      });

      const res = await createDocumentPost(
        makeJsonRequest('http://localhost:3000/api/documents', 'POST', {
          title: 'SOP Duplikat Lampiran',
          documentTypeId: DOC_TYPE_ID,
          fileAssetId: FILE_ASSET_ID,
        })
      );

      expect(res.status).toBe(409);
      const json = await res.json();
      expect(json.error).toContain('terlampir');
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('creates document atomically with server recordedAt, attaches PENDING file, and logs audit event', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      let insertedValues: Record<string, unknown> | null = null;
      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([
                  {
                    id: FILE_ASSET_ID,
                    originalFilename: 'kajian-teknis.pdf',
                    mimeType: 'application/pdf',
                    originalSizeBytes: 3200000,
                    storedSizeBytes: 1100000,
                    isCompressed: true,
                  },
                ]),
              }),
            }),
          }),
          select: vi
            .fn()
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([
                    {
                      id: DOC_TYPE_ID,
                      name: 'Kajian Teknis',
                      badgeColor: 'teal',
                    },
                  ]),
                }),
              }),
            })
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([{ fullName: 'Rina Setiawati' }]),
                }),
              }),
            }),
          insert: vi.fn().mockReturnValue({
            values: vi.fn((vals: Record<string, unknown>) => {
              insertedValues = vals;
              return {
                returning: vi.fn().mockResolvedValue([
                  {
                    id: DOC_ID,
                    title: vals.title,
                    documentTypeId: vals.documentTypeId,
                    notes: vals.notes,
                    recordedAt: vals.recordedAt,
                    fileAssetId: vals.fileAssetId,
                    createdBy: vals.createdBy,
                    updatedAt: vals.updatedAt,
                  },
                ]),
              };
            }),
          }),
        };
        return cb(tx);
      });

      const res = await createDocumentPost(
        makeJsonRequest('http://localhost:3000/api/documents', 'POST', {
          title: '  Kajian Teknis Infrastruktur  ',
          documentTypeId: DOC_TYPE_ID,
          notes: 'Dokumen final',
          fileAssetId: FILE_ASSET_ID,
          recordedAt: '1999-01-01T00:00:00.000Z',
        })
      );

      expect(res.status).toBe(201);
      expect(insertedValues).not.toBeNull();
      expect(insertedValues!.recordedAt).toBeInstanceOf(Date);
      expect((insertedValues!.recordedAt as Date).toISOString()).not.toBe(
        '1999-01-01T00:00:00.000Z'
      );

      const json = await res.json();
      expect(json.document).toMatchObject({
        id: DOC_ID,
        title: 'Kajian Teknis Infrastruktur',
        documentTypeId: DOC_TYPE_ID,
        documentType: {
          id: DOC_TYPE_ID,
          name: 'Kajian Teknis',
          badgeColor: 'teal',
        },
        notes: 'Dokumen final',
        createdBy: STAF_TU_USER.id,
        createdByName: 'Rina Setiawati',
      });
      expect(json.document.recordedAt).not.toBe('1999-01-01T00:00:00.000Z');
      expect(mockRecordAuditLog).toHaveBeenCalledTimes(1);
      expect(mockRecordAuditLog.mock.calls[0]?.[0]).toMatchObject({
        actorUserId: STAF_TU_USER.id,
        action: 'OTHER_DOCUMENT_CREATED',
        entityType: 'other_document',
        entityId: DOC_ID,
      });
    });
  });

  describe('GET / PATCH / DELETE /api/documents/[id]', () => {
    it('returns 400 when id is not a valid UUID', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const rGet = await getDocumentRoute(
        new NextRequest('http://localhost:3000/api/documents/bad-id'),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(rGet.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const rPatch = await patchDocumentRoute(
        makeJsonRequest('http://localhost:3000/api/documents/bad-id', 'PATCH', {
          title: 'X',
        }),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(rPatch.status).toBe(400);

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const rDelete = await deleteDocumentRoute(
        new NextRequest('http://localhost:3000/api/documents/bad-id', {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: 'bad-id' }) }
      );
      expect(rDelete.status).toBe(400);
    });

    it('rejects PATCH with only recordedAt (immutable) and preserves recordedAt when updating other fields', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });
      const tamperOnlyRes = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          { recordedAt: '1999-01-01T00:00:00.000Z' }
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(tamperOnlyRes.status).toBe(400);
      expect(mockDbTransaction).not.toHaveBeenCalled();

      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const originalRecordedAt = new Date('2026-12-10T08:00:00.000Z');
      let capturedSetPayload: Record<string, unknown> | null = null;
      const updateCalls: Array<Record<string, unknown>> = [];

      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          select: vi
            .fn()
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    for: vi.fn().mockResolvedValue([
                      {
                        id: DOC_ID,
                        title: 'Judul Lama',
                        documentTypeId: DOC_TYPE_ID,
                        notes: 'Catatan lama',
                        recordedAt: originalRecordedAt,
                        fileAssetId: FILE_ASSET_ID,
                        createdBy: STAF_TU_USER.id,
                      },
                    ]),
                  }),
                }),
              }),
            })
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([{ id: DOC_TYPE_ID_2 }]),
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
                            id: DOC_ID,
                            title: 'Judul Baru',
                            documentTypeId: DOC_TYPE_ID_2,
                            documentTypeName: 'SOP',
                            documentTypeBadgeColor: 'emerald',
                            notes: 'Catatan lama',
                            recordedAt: originalRecordedAt,
                            fileAssetId: FILE_ASSET_ID_2,
                            originalFilename: 'sop-v2.pdf',
                            mimeType: 'application/pdf',
                            originalSizeBytes: 2000,
                            storedSizeBytes: 1000,
                            isCompressed: true,
                            createdBy: STAF_TU_USER.id,
                            createdByName: 'Rina Setiawati',
                            updatedAt: new Date('2026-12-18T03:00:00.000Z'),
                          },
                        ]),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          update: vi
            .fn()
            .mockImplementationOnce(() => ({
              set: vi.fn((vals: Record<string, unknown>) => {
                updateCalls.push(vals);
                return {
                  where: vi.fn().mockReturnValue({
                    returning: vi.fn().mockResolvedValue([
                      {
                        id: FILE_ASSET_ID_2,
                        originalFilename: 'sop-v2.pdf',
                        mimeType: 'application/pdf',
                        originalSizeBytes: 2000,
                        storedSizeBytes: 1000,
                        isCompressed: true,
                      },
                    ]),
                  }),
                };
              }),
            }))
            .mockImplementationOnce(() => ({
              set: vi.fn((vals: Record<string, unknown>) => {
                updateCalls.push(vals);
                capturedSetPayload = vals;
                return {
                  where: vi.fn().mockReturnValue({
                    returning: vi.fn().mockResolvedValue([{ id: DOC_ID }]),
                  }),
                };
              }),
            }))
            .mockImplementationOnce(() => ({
              set: vi.fn((vals: Record<string, unknown>) => {
                updateCalls.push(vals);
                return {
                  where: vi.fn().mockResolvedValue(undefined),
                };
              }),
            })),
        };
        return cb(tx);
      });

      const patchRes = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          {
            title: 'Judul Baru',
            documentTypeId: DOC_TYPE_ID_2,
            fileAssetId: FILE_ASSET_ID_2,
            recordedAt: '1999-01-01T00:00:00.000Z',
          }
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );

      expect(patchRes.status).toBe(200);
      expect(capturedSetPayload).not.toBeNull();
      expect('recordedAt' in capturedSetPayload!).toBe(false);
      expect(updateCalls.some((u) => u.status === 'ORPHANED')).toBe(true);
      const json = await patchRes.json();
      expect(json.document.recordedAt).toBe(originalRecordedAt.toISOString());
      expect(mockRecordAuditLog.mock.calls[0]?.[0]).toMatchObject({
        action: 'OTHER_DOCUMENT_UPDATED',
        entityType: 'other_document',
        entityId: DOC_ID,
      });
    });

    it('returns 409 on PATCH if replacement fileAssetId is already attached', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          select: vi
            .fn()
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    for: vi.fn().mockResolvedValue([
                      {
                        id: DOC_ID,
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
        };
        return cb(tx);
      });

      const res = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          { fileAssetId: FILE_ASSET_ID_2 }
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );

      expect(res.status).toBe(409);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('soft-deletes document on DELETE and records OTHER_DOCUMENT_DELETED audit log', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      const deletedSetRef: { value: Record<string, unknown> | null } = {
        value: null,
      };
      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          update: vi.fn().mockReturnValue({
            set: vi.fn((vals: Record<string, unknown>) => {
              deletedSetRef.value = vals;
              return {
                where: vi.fn().mockReturnValue({
                  returning: vi.fn().mockResolvedValue([
                    {
                      id: DOC_ID,
                      title: 'SOP Lama',
                      documentTypeId: DOC_TYPE_ID,
                    },
                  ]),
                }),
              };
            }),
          }),
        };
        return cb(tx);
      });

      const res = await deleteDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: DOC_ID }) }
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, id: DOC_ID });
      expect(deletedSetRef.value?.deletedAt).toBeInstanceOf(Date);
      expect(mockRecordAuditLog.mock.calls[0]?.[0]).toMatchObject({
        actorUserId: STAF_TU_USER.id,
        action: 'OTHER_DOCUMENT_DELETED',
        entityType: 'other_document',
        entityId: DOC_ID,
      });
    });

    it('returns 404 on DELETE when document does not exist or is already deleted', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          update: vi.fn().mockReturnValue({
            set: vi.fn().mockReturnValue({
              where: vi.fn().mockReturnValue({
                returning: vi.fn().mockResolvedValue([]),
              }),
            }),
          }),
        };
        return cb(tx);
      });

      const res = await deleteDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`, {
          method: 'DELETE',
        }),
        { params: Promise.resolve({ id: DOC_ID }) }
      );

      expect(res.status).toBe(404);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });

    it('returns 200 on GET /api/documents/[id] and 404 when missing', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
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
      const notFoundRes = await getDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(notFoundRes.status).toBe(404);

      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockDbSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            innerJoin: vi.fn().mockReturnValue({
              innerJoin: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockResolvedValue([
                    {
                      id: DOC_ID,
                      title: 'SOP Pengarsipan',
                      documentTypeId: DOC_TYPE_ID,
                      documentTypeName: 'SOP',
                      documentTypeBadgeColor: 'emerald',
                      notes: null,
                      recordedAt: new Date('2026-12-17T03:00:00.000Z'),
                      fileAssetId: FILE_ASSET_ID,
                      originalFilename: 'sop.pdf',
                      mimeType: 'application/pdf',
                      originalSizeBytes: 1000,
                      storedSizeBytes: 500,
                      isCompressed: true,
                      createdBy: STAF_TU_USER.id,
                      createdByName: 'Rina Setiawati',
                      updatedAt: new Date('2026-12-17T03:00:00.000Z'),
                    },
                  ]),
                }),
              }),
            }),
          }),
        }),
      });
      const okRes = await getDocumentRoute(
        new NextRequest(`http://localhost:3000/api/documents/${DOC_ID}`),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(okRes.status).toBe(200);
      const okJson = await okRes.json();
      expect(okJson.document.title).toBe('SOP Pengarsipan');
    });

    it('returns 409 on PATCH when optimistic fileAssetId swap detects concurrent update', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: STAF_TU_USER });

      mockDbTransaction.mockImplementationOnce(async (cb) => {
        const tx = {
          select: vi
            .fn()
            .mockReturnValueOnce({
              from: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  limit: vi.fn().mockReturnValue({
                    for: vi.fn().mockResolvedValue([
                      {
                        id: DOC_ID,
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
                  limit: vi.fn().mockResolvedValue([{ id: DOC_ID }]),
                }),
              }),
            }),
          update: vi
            .fn()
            .mockImplementationOnce(() => ({
              set: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  returning: vi.fn().mockResolvedValue([
                    {
                      id: FILE_ASSET_ID_2,
                      originalFilename: 'new.pdf',
                      mimeType: 'application/pdf',
                      originalSizeBytes: 1000,
                      storedSizeBytes: 500,
                      isCompressed: false,
                    },
                  ]),
                }),
              }),
            }))
            .mockImplementationOnce(() => ({
              set: vi.fn().mockReturnValue({
                where: vi.fn().mockReturnValue({
                  returning: vi.fn().mockResolvedValue([]),
                }),
              }),
            })),
        };
        return cb(tx);
      });

      const res = await patchDocumentRoute(
        makeJsonRequest(
          `http://localhost:3000/api/documents/${DOC_ID}`,
          'PATCH',
          { fileAssetId: FILE_ASSET_ID_2 }
        ),
        { params: Promise.resolve({ id: DOC_ID }) }
      );
      expect(res.status).toBe(409);
      expect(mockRecordAuditLog).not.toHaveBeenCalled();
    });
  });
});

describe('listOtherDocuments page clamping', () => {
  beforeEach(() => {
    mockDbSelect.mockReset();
  });

  function queueSelects(total: number) {
    mockDbSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([{ count: total }]),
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
    return offset;
  }

  it('clamps a page beyond totalPages to the last page', async () => {
    const offset = queueSelects(25);
    const result = await listOtherDocuments({ page: 99, pageSize: 10 });
    expect(result.page).toBe(3);
    expect(offset).toHaveBeenCalledWith(20);
  });

  it('still rejects page < 1 via validation', async () => {
    await expect(listOtherDocuments({ page: 0, pageSize: 10 })).rejects.toThrow();
  });

  it('reports page 1 for an empty result set', async () => {
    queueSelects(0);
    const result = await listOtherDocuments({ page: 7, pageSize: 10 });
    expect(result.page).toBe(1);
    expect(result.items).toEqual([]);
  });
});
