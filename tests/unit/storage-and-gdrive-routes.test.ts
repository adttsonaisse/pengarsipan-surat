import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SessionUser } from '@/lib/auth/session';

const mockRequireApiSession = vi.fn();
const mockGetStorageProvider = vi.fn();
const mockRecordAuditLog = vi.fn();
const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockGenerateAuthUrl = vi.fn();
const mockGetToken = vi.fn();
const mockSetCredentials = vi.fn();
const mockUserinfoGet = vi.fn();
const mockFilesDelete = vi.fn();

vi.mock('@/lib/auth/rbac', () => ({
  requireApiSession: (...args: unknown[]) => mockRequireApiSession(...args),
}));

vi.mock('@/lib/storage', async () => {
  const actual = await vi.importActual<typeof import('@/lib/storage')>(
    '@/lib/storage'
  );
  return {
    ...actual,
    getStorageProvider: (...args: unknown[]) => mockGetStorageProvider(...args),
  };
});

vi.mock('@/lib/audit', () => ({
  recordAuditLog: (...args: unknown[]) => mockRecordAuditLog(...args),
}));

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
  },
}));

vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: vi.fn(function () {
        return {
          generateAuthUrl: (...args: unknown[]) => mockGenerateAuthUrl(...args),
          getToken: (...args: unknown[]) => mockGetToken(...args),
          setCredentials: (...args: unknown[]) => mockSetCredentials(...args),
        };
      }),
    },
    oauth2: vi.fn(() => ({
      userinfo: {
        get: (...args: unknown[]) => mockUserinfoGet(...args),
      },
    })),
    drive: vi.fn(() => ({
      files: {
        delete: (...args: unknown[]) => mockFilesDelete(...args),
      },
    })),
  },
}));

import { decryptSecret } from '@/lib/crypto';
import { StorageDisconnectedError } from '@/lib/storage';
import { GDRIVE_OAUTH_STATE_COOKIE_NAME } from '@/lib/storage/gdrive-oauth';
import { GET as quotaGet } from '@/app/api/storage/quota/route';
import { GET as connectGet } from '@/app/api/integrations/gdrive/connect/route';
import { GET as callbackGet } from '@/app/api/integrations/gdrive/callback/route';
import { POST as disconnectPost } from '@/app/api/integrations/gdrive/disconnect/route';

const TEST_ENCRYPTION_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const ADMIN_USER: SessionUser = {
  id: 'admin-1',
  fullName: 'Administrator Sistem',
  email: 'admin@instansi.go.id',
  jobTitle: 'Administrator Sistem',
  role: 'ADMIN',
  departmentId: null,
};

const BAGIAN_USER: SessionUser = {
  id: 'bagian-1',
  fullName: 'Siti Rahma',
  email: 'kepegawaian@instansi.go.id',
  jobTitle: 'Kepala Bagian Kepegawaian',
  role: 'BAGIAN',
  departmentId: 'dept-1',
};

function mockSettingsSelect(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const from = vi.fn().mockReturnValue({ where });
  mockDbSelect.mockReturnValue({ from });
}

describe('Storage Quota & Google Drive OAuth API routes', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;
    process.env.GOOGLE_CLIENT_ID = 'client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'client-secret';
    process.env.GOOGLE_REDIRECT_URI =
      'http://localhost:3000/api/integrations/gdrive/callback';
    process.env.APP_URL = 'http://localhost:3000';

    mockRequireApiSession.mockReset();
    mockGetStorageProvider.mockReset();
    mockRecordAuditLog.mockReset();
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockGenerateAuthUrl.mockReset();
    mockGetToken.mockReset();
    mockSetCredentials.mockReset();
    mockUserinfoGet.mockReset();
    mockFilesDelete.mockReset();

    const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
    const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
    mockDbInsert.mockReturnValue({ values });
  });

  describe('GET /api/storage/quota', () => {
    it('requires authentication and returns quota for any authenticated role', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
        }),
      });
      const unauthRes = await quotaGet();
      expect(unauthRes.status).toBe(401);

      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockGetStorageProvider.mockReturnValueOnce({
        getQuota: vi.fn().mockResolvedValue({
          connected: true,
          accountEmail: 'arsip@instansi.go.id',
          rootFolder: '/e-Arsip',
          usedBytes: 500,
          totalBytes: 1000,
          percent: 50,
          lastSyncedAt: '2026-12-17T00:00:00.000Z',
        }),
      });

      const okRes = await quotaGet();
      expect(okRes.status).toBe(200);
      expect(await okRes.json()).toEqual({
        connected: true,
        unavailable: false,
        accountEmail: 'arsip@instansi.go.id',
        rootFolder: '/e-Arsip',
        usedBytes: 500,
        totalBytes: 1000,
        percent: 50,
        lastSyncedAt: '2026-12-17T00:00:00.000Z',
      });
    });

    it('returns graceful fallback without failing when storage provider throws (FR-001)', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: BAGIAN_USER });
      mockGetStorageProvider.mockReturnValueOnce({
        getQuota: vi
          .fn()
          .mockRejectedValue(
            new StorageDisconnectedError('Koneksi Google Drive terputus')
          ),
      });

      const res = await quotaGet();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        connected: false,
        unavailable: true,
        accountEmail: null,
        rootFolder: '/e-Arsip',
        usedBytes: 0,
        totalBytes: 0,
        percent: 0,
        lastSyncedAt: null,
      });
    });
  });

  describe('GET /api/integrations/gdrive/connect', () => {
    it('enforces ADMIN role and returns 503 when OAuth env config is missing', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
        }),
      });
      const forbiddenRes = await connectGet();
      expect(forbiddenRes.status).toBe(403);
      expect(mockRequireApiSession).toHaveBeenCalledWith(['ADMIN']);

      delete process.env.GOOGLE_CLIENT_ID;
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const misconfiguredRes = await connectGet();
      expect(misconfiguredRes.status).toBe(503);
    });

    it('redirects to Google OAuth consent URL with required scopes and sets CSRF state cookie', async () => {
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      mockGenerateAuthUrl.mockImplementationOnce(
        (opts: { state: string }) =>
          `https://accounts.google.com/o/oauth2/v2/auth?state=${opts.state}`
      );

      const res = await connectGet();
      expect(res.status).toBe(307);

      expect(mockGenerateAuthUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          access_type: 'offline',
          prompt: 'consent',
          scope: [
            'https://www.googleapis.com/auth/drive.file',
            'https://www.googleapis.com/auth/drive.metadata.readonly',
            'https://www.googleapis.com/auth/userinfo.email',
          ],
          state: expect.stringMatching(/^[0-9a-f]{64}$/),
        })
      );

      const stateCookie = res.cookies.get(GDRIVE_OAUTH_STATE_COOKIE_NAME);
      expect(stateCookie?.value).toMatch(/^[0-9a-f]{64}$/);
      expect(stateCookie?.httpOnly).toBe(true);
      expect(stateCookie?.sameSite).toBe('lax');
      expect(res.headers.get('location')).toContain(
        `state=${stateCookie?.value}`
      );
    });
  });

  describe('GET /api/integrations/gdrive/callback', () => {
    it('enforces ADMIN role and rejects missing/mismatched CSRF state while clearing cookie', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
        }),
      });
      const forbiddenRes = await callbackGet(
        new NextRequest(
          'http://localhost:3000/api/integrations/gdrive/callback?code=abc&state=123'
        )
      );
      expect(forbiddenRes.status).toBe(403);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      const badStateRes = await callbackGet(
        new NextRequest(
          'http://localhost:3000/api/integrations/gdrive/callback?code=abc&state=wrong-state',
          {
            headers: {
              cookie: `${GDRIVE_OAUTH_STATE_COOKIE_NAME}=expected-state`,
            },
          }
        )
      );
      expect(badStateRes.status).toBe(400);
      expect(badStateRes.cookies.get(GDRIVE_OAUTH_STATE_COOKIE_NAME)?.maxAge).toBe(
        0
      );
      expect(mockGetToken).not.toHaveBeenCalled();
    });

    it('exchanges code, encrypts tokens, upserts systemSettings, logs GDRIVE_CONNECTED, and redirects', async () => {
      const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
      const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
      mockDbInsert.mockReturnValue({ values });
      mockSettingsSelect([]);

      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });
      mockGetToken.mockResolvedValueOnce({
        tokens: {
          refresh_token: 'oauth-refresh-token',
          access_token: 'oauth-access-token',
          expiry_date: 1800000000000,
        },
      });
      mockUserinfoGet.mockResolvedValueOnce({
        data: { email: 'arsip@instansi.go.id' },
      });

      const state = 'a'.repeat(64);
      const res = await callbackGet(
        new NextRequest(
          `http://localhost:3000/api/integrations/gdrive/callback?code=auth-code-123&state=${state}`,
          {
            headers: {
              cookie: `${GDRIVE_OAUTH_STATE_COOKIE_NAME}=${state}`,
            },
          }
        )
      );

      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toBe(
        'http://localhost:3000/pengaturan?gdrive=connected'
      );
      expect(res.cookies.get(GDRIVE_OAUTH_STATE_COOKIE_NAME)?.maxAge).toBe(0);

      const inserted = values.mock.calls[0][0] as {
        id: string;
        gdriveConnected: boolean;
        gdriveAccountEmail: string;
        gdriveRefreshTokenEnc: string;
        gdriveAccessTokenEnc: string;
      };
      expect(inserted.id).toBe('default');
      expect(inserted.gdriveConnected).toBe(true);
      expect(inserted.gdriveAccountEmail).toBe('arsip@instansi.go.id');
      expect(decryptSecret(inserted.gdriveRefreshTokenEnc)).toBe(
        'oauth-refresh-token'
      );
      expect(decryptSecret(inserted.gdriveAccessTokenEnc)).toBe(
        'oauth-access-token'
      );

      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'GDRIVE_CONNECTED',
          entityType: 'system_settings',
          entityId: 'default',
        })
      );
    });
  });

  describe('POST /api/integrations/gdrive/disconnect', () => {
    it('enforces ADMIN role, clears tokens without deleting Drive files, and logs GDRIVE_DISCONNECTED', async () => {
      mockRequireApiSession.mockResolvedValueOnce({
        response: new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
        }),
      });
      const forbiddenRes = await disconnectPost();
      expect(forbiddenRes.status).toBe(403);

      const onConflictDoUpdate = vi.fn().mockResolvedValue(undefined);
      const values = vi.fn().mockReturnValue({ onConflictDoUpdate });
      mockDbInsert.mockReturnValue({ values });
      mockRequireApiSession.mockResolvedValueOnce({ user: ADMIN_USER });

      const res = await disconnectPost();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, connected: false });

      expect(onConflictDoUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          set: expect.objectContaining({
            gdriveConnected: false,
            gdriveAccountEmail: null,
            gdriveRefreshTokenEnc: null,
            gdriveAccessTokenEnc: null,
            gdriveTokenExpiresAt: null,
          }),
        })
      );
      expect(mockFilesDelete).not.toHaveBeenCalled();
      expect(mockRecordAuditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          actorUserId: ADMIN_USER.id,
          action: 'GDRIVE_DISCONNECTED',
          entityType: 'system_settings',
          entityId: 'default',
        })
      );
    });
  });
});
