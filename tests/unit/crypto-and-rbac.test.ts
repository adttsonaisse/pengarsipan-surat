import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';

const mockDbSelect = vi.fn();
const mockDbInsert = vi.fn();
const mockDbDelete = vi.fn();
const mockCookies = vi.fn();
const mockIo = vi.fn();

vi.mock('@/db', () => ({
  db: {
    select: (...args: unknown[]) => mockDbSelect(...args),
    insert: (...args: unknown[]) => mockDbInsert(...args),
    delete: (...args: unknown[]) => mockDbDelete(...args),
  },
}));

vi.mock('next/headers', () => ({
  cookies: () => mockCookies(),
}));

vi.mock('next/cache', () => ({
  io: () => mockIo(),
}));

import {
  encryptSecret,
  decryptSecret,
  hashToken,
  generateSessionToken,
} from '@/lib/crypto';
import { canAccess, requireApiSession, type Permission } from '@/lib/auth/rbac';
import {
  getSessionUser,
  getSessionUserFromToken,
  SESSION_COOKIE_NAME,
} from '@/lib/auth/session';
import { proxy, config as proxyConfig } from '@/proxy';
import { POST as loginPost } from '@/app/api/auth/login/route';
import { POST as logoutPost } from '@/app/api/auth/logout/route';
import { GET as meGet } from '@/app/api/auth/me/route';

function mockSelectResult(rows: unknown[]) {
  const limit = vi.fn().mockResolvedValue(rows);
  const where = vi.fn().mockReturnValue({ limit });
  const innerJoin = vi.fn().mockReturnValue({ where });
  const from = vi.fn().mockReturnValue({ innerJoin, where });
  mockDbSelect.mockReturnValue({ from });
}

describe('crypto & rbac', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    mockDbSelect.mockReset();
    mockCookies.mockReset();
  });

  it('encrypts and decrypts OAuth refresh tokens with AES-256-GCM', () => {
    const encrypted = encryptSecret('refresh_token_secret_123');
    expect(encrypted).not.toContain('refresh_token_secret_123');
    expect(decryptSecret(encrypted)).toBe('refresh_token_secret_123');
  });

  it('produces unique ciphertexts for identical plaintexts using random IVs', () => {
    const first = encryptSecret('same_secret');
    const second = encryptSecret('same_secret');
    expect(first).not.toBe(second);
    expect(decryptSecret(first)).toBe('same_secret');
    expect(decryptSecret(second)).toBe('same_secret');
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret('secret');
    const replacement = encrypted.endsWith('ff') ? '00' : 'ff';
    const tampered = encrypted.slice(0, -2) + replacement;
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('rejects malformed ciphertext payloads and missing/invalid encryption keys', () => {
    expect(() => decryptSecret('invalid-format')).toThrow();
    expect(() => decryptSecret('')).toThrow();

    process.env.ENCRYPTION_KEY = 'too-short';
    expect(() => encryptSecret('secret')).toThrow();
  });

  it('hashes tokens deterministically and generates random session tokens', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe('abc');

    const t1 = generateSessionToken();
    const t2 = generateSessionToken();
    expect(t1).toMatch(/^[0-9a-f]{64}$/);
    expect(t2).toMatch(/^[0-9a-f]{64}$/);
    expect(t1).not.toBe(t2);
  });

  it('enforces RBAC matrix across all 4 roles', () => {
    expect(canAccess('ADMIN', 'settings:manage')).toBe(true);
    expect(canAccess('STAF_TU', 'settings:manage')).toBe(false);
    expect(canAccess('STAF_TU', 'letters:write')).toBe(true);
    expect(canAccess('PIMPINAN', 'letters:write')).toBe(false);
    expect(canAccess('PIMPINAN', 'dispositions:create')).toBe(true);
    expect(canAccess('BAGIAN', 'dispositions:create')).toBe(false);
    expect(canAccess('BAGIAN', 'dispositions:update_own')).toBe(true);

    const allPermissions: Permission[] = [
      'settings:manage',
      'upload:write',
      'letters:read',
      'letters:write',
      'letters:export',
      'documents:read',
      'documents:write',
      'categories:write',
      'dispositions:create',
      'dispositions:view_all',
      'dispositions:update_all',
      'dispositions:update_own',
    ];

    for (const permission of allPermissions) {
      expect(canAccess('ADMIN', permission)).toBe(true);
    }

    expect(canAccess('STAF_TU', 'upload:write')).toBe(true);
    expect(canAccess('STAF_TU', 'documents:write')).toBe(true);
    expect(canAccess('STAF_TU', 'categories:write')).toBe(true);
    expect(canAccess('STAF_TU', 'dispositions:view_all')).toBe(true);
    expect(canAccess('STAF_TU', 'dispositions:update_all')).toBe(true);

    expect(canAccess('PIMPINAN', 'upload:write')).toBe(false);
    expect(canAccess('PIMPINAN', 'letters:export')).toBe(true);
    expect(canAccess('PIMPINAN', 'dispositions:view_all')).toBe(true);
    expect(canAccess('PIMPINAN', 'dispositions:update_all')).toBe(true);

    expect(canAccess('BAGIAN', 'letters:read')).toBe(true);
    expect(canAccess('BAGIAN', 'documents:read')).toBe(true);
    expect(canAccess('BAGIAN', 'letters:export')).toBe(false);
    expect(canAccess('BAGIAN', 'dispositions:view_all')).toBe(false);
    expect(canAccess('BAGIAN', 'dispositions:update_all')).toBe(false);
  });
});

describe('session validation & requireApiSession', () => {
  beforeEach(() => {
    mockDbSelect.mockReset();
    mockCookies.mockReset();
  });

  it('returns null without querying DB for missing, empty, oversized, or control-char tokens', async () => {
    expect(await getSessionUserFromToken(undefined)).toBeNull();
    expect(await getSessionUserFromToken(null)).toBeNull();
    expect(await getSessionUserFromToken('')).toBeNull();
    expect(await getSessionUserFromToken('   ')).toBeNull();
    expect(await getSessionUserFromToken('a'.repeat(600))).toBeNull();
    expect(await getSessionUserFromToken('abc\x00def')).toBeNull();
    expect(mockDbSelect).not.toHaveBeenCalled();
  });

  it('returns null when session is expired, missing in DB, or user is inactive', async () => {
    mockSelectResult([
      {
        id: 'user-1',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
        expiresAt: new Date(Date.now() - 60_000),
      },
    ]);
    expect(await getSessionUserFromToken('expired-token')).toBeNull();

    mockSelectResult([
      {
        id: 'user-1',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: false,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);
    expect(await getSessionUserFromToken('inactive-user-token')).toBeNull();

    mockSelectResult([]);
    expect(await getSessionUserFromToken('unknown-token')).toBeNull();
  });

  it('waits for io() before validating the session so prefetch prerenders stop there', async () => {
    let resolveIo = () => {};
    mockIo.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveIo = resolve;
      })
    );
    mockCookies.mockResolvedValue({ get: () => ({ value: 'some-token' }) });
    mockSelectResult([]);

    const pending = getSessionUser();
    await vi.waitFor(() => expect(mockIo).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setImmediate(resolve));
    expect(mockDbSelect).not.toHaveBeenCalled();

    resolveIo();
    expect(await pending).toBeNull();
    expect(mockDbSelect).toHaveBeenCalledTimes(1);
  });

  it('returns null gracefully when cookie store or DB throws unexpected errors', async () => {
    mockCookies.mockRejectedValue(new Error('malformed cookie store'));
    expect(await getSessionUser()).toBeNull();

    mockDbSelect.mockImplementation(() => {
      throw new Error('db connection dropped');
    });
    expect(await getSessionUserFromToken('some-token')).toBeNull();
  });

  it('returns SessionUser and enforces roles in requireApiSession', async () => {
    mockCookies.mockResolvedValue({
      get: (name: string) =>
        name === SESSION_COOKIE_NAME ? { value: 'valid-token' } : undefined,
    });
    mockSelectResult([
      {
        id: 'user-tu',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);

    const okResult = await requireApiSession(['ADMIN', 'STAF_TU']);
    expect('user' in okResult).toBe(true);
    if ('user' in okResult) {
      expect(okResult.user.role).toBe('STAF_TU');
    }

    const forbiddenResult = await requireApiSession(['ADMIN']);
    expect('response' in forbiddenResult).toBe(true);
    if ('response' in forbiddenResult) {
      expect(forbiddenResult.response.status).toBe(403);
    }

    mockCookies.mockResolvedValue({
      get: () => undefined,
    });
    const unauthResult = await requireApiSession();
    expect('response' in unauthResult).toBe(true);
    if ('response' in unauthResult) {
      expect(unauthResult.response.status).toBe(401);
    }
  });
});

describe('Next.js 16 proxy routing', () => {
  it('defines a static matcher excluding api, _next static/image, and static assets while matching pages and /login', () => {
    expect(Array.isArray(proxyConfig.matcher)).toBe(true);
    const pattern = proxyConfig.matcher[0];
    expect(pattern).toContain('api');
    expect(pattern).toContain('_next/static');
    expect(pattern).toContain('_next/image');
    expect(pattern).toContain('favicon');

    const matcherRegex = new RegExp(`^${pattern}$`);
    expect(matcherRegex.test('/')).toBe(true);
    expect(matcherRegex.test('/login')).toBe(true);
    expect(matcherRegex.test('/arsip-surat')).toBe(true);
    expect(matcherRegex.test('/api/auth/login')).toBe(false);
    expect(matcherRegex.test('/_next/static/chunk.js')).toBe(false);
    expect(matcherRegex.test('/_next/image')).toBe(false);
    expect(matcherRegex.test('/favicon.ico')).toBe(false);
    expect(matcherRegex.test('/next.svg')).toBe(false);
  });

  it('redirects unauthenticated page requests to /login', () => {
    const req = new NextRequest('http://localhost:3000/arsip-surat');
    const res = proxy(req);
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
  });

  it('allows /login without session cookie', () => {
    const req = new NextRequest('http://localhost:3000/login');
    const res = proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
  });

  it('redirects /login to / when session cookie is present, unless reason=expired', () => {
    const withCookie = new NextRequest('http://localhost:3000/login', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=abc123` },
    });
    const redirectRes = proxy(withCookie);
    expect(redirectRes.status).toBe(307);
    expect(new URL(redirectRes.headers.get('location')!).pathname).toBe('/');

    const expiredRetry = new NextRequest('http://localhost:3000/login?reason=expired', {
      headers: { cookie: `${SESSION_COOKIE_NAME}=stale_token` },
    });
    const passRes = proxy(expiredRetry);
    expect(passRes.status).toBe(200);
    expect(passRes.headers.get('location')).toBeNull();
  });
});

describe('auth route handlers', () => {
  beforeEach(() => {
    mockDbSelect.mockReset();
    mockDbInsert.mockReset();
    mockDbDelete.mockReset();
    mockCookies.mockReset();
  });

  it('normalizes email, rejects inactive/invalid users with generic 401, and issues session cookie on valid login', async () => {
    const passwordHash = await bcrypt.hash('Password123!', 4);
    const insertValues = vi.fn().mockResolvedValue(undefined);
    mockDbInsert.mockReturnValue({ values: insertValues });

    // 1. Inactive user -> 401 generic error
    mockSelectResult([
      {
        id: 'u-1',
        fullName: 'Inactive User',
        email: 'inactive@instansi.go.id',
        passwordHash,
        jobTitle: 'Staf',
        role: 'STAF_TU',
        departmentId: null,
        isActive: false,
      },
    ]);
    const inactiveRes = await loginPost(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: '  INACTIVE@INSTANSI.GO.ID ',
          password: 'Password123!',
        }),
      })
    );
    expect(inactiveRes.status).toBe(401);
    expect(await inactiveRes.json()).toEqual({
      error: 'Email atau kata sandi salah',
    });

    // 2. Wrong password -> 401 generic error
    mockSelectResult([
      {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        passwordHash,
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
      },
    ]);
    const wrongPwRes = await loginPost(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'rina.tu@instansi.go.id',
          password: 'wrong-password',
        }),
      })
    );
    expect(wrongPwRes.status).toBe(401);
    expect(await wrongPwRes.json()).toEqual({
      error: 'Email atau kata sandi salah',
    });

    // 3. Valid login -> 200, cookie set, session & audit log written
    mockSelectResult([
      {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        passwordHash,
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
      },
    ]);
    const okRes = await loginPost(
      new NextRequest('http://localhost:3000/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: ' Rina.TU@instansi.go.id ',
          password: 'Password123!',
        }),
      })
    );
    expect(okRes.status).toBe(200);
    const body = await okRes.json();
    expect(body).toEqual({
      user: {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
      },
    });
    expect(okRes.cookies.get(SESSION_COOKIE_NAME)?.value).toMatch(/^[0-9a-f]{64}$/);
    expect(mockDbInsert).toHaveBeenCalledTimes(2);
    expect(insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'AUTH_LOGIN',
        entityType: 'user',
        entityId: 'u-2',
      })
    );
  });

  it('clears session cookie and deletes DB session on POST /api/auth/logout', async () => {
    const deleteWhere = vi.fn().mockResolvedValue(undefined);
    mockDbDelete.mockReturnValue({ where: deleteWhere });
    const insertValues = vi.fn().mockResolvedValue(undefined);
    mockDbInsert.mockReturnValue({ values: insertValues });
    mockSelectResult([
      {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);

    const res = await logoutPost(
      new NextRequest('http://localhost:3000/api/auth/logout', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=raw-session-token` },
      })
    );
    expect(res.status).toBe(200);
    expect(mockDbDelete).toHaveBeenCalledTimes(1);
    expect(res.cookies.get(SESSION_COOKIE_NAME)?.value).toBe('');
    expect(res.cookies.get(SESSION_COOKIE_NAME)?.maxAge).toBe(0);
  });

  it('returns { user } or 401 on GET /api/auth/me', async () => {
    mockCookies.mockResolvedValue({ get: () => undefined });
    const unauth = await meGet();
    expect(unauth.status).toBe(401);

    mockCookies.mockResolvedValue({
      get: (name: string) =>
        name === SESSION_COOKIE_NAME ? { value: 'valid-token' } : undefined,
    });
    mockSelectResult([
      {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
        isActive: true,
        expiresAt: new Date(Date.now() + 60_000),
      },
    ]);
    const ok = await meGet();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({
      user: {
        id: 'u-2',
        fullName: 'Rina Setiawati',
        email: 'rina.tu@instansi.go.id',
        jobTitle: 'Staf Tata Usaha',
        role: 'STAF_TU',
        departmentId: null,
      },
    });
  });
});
