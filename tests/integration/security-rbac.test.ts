import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

const BASE_URL = process.env.TEST_BASE_URL ?? 'http://localhost:3000';
const PASSWORD = 'Password123!';
const RUN = Date.now();

const ACCOUNTS = {
  ADMIN: 'admin@instansi.go.id',
  STAF_TU: 'rina.tu@instansi.go.id',
  PIMPINAN: 'pimpinan@instansi.go.id',
  BAGIAN: 'kepegawaian@instansi.go.id',
} as const;
type Role = keyof typeof ACCOUNTS;

const cookies = {} as Record<Role, string>;

const MINIMAL_PDF = Buffer.from(
  `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj
trailer<</Root 1 0 R/Size 4>>
%%EOF
`
);

type Opts = {
  role?: Role;
  json?: unknown;
  body?: BodyInit;
};

async function call(method: string, path: string, opts: Opts = {}) {
  const headers: Record<string, string> = {};
  if (opts.role) headers.cookie = cookies[opts.role];
  let body = opts.body;
  if (opts.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  return fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body,
    redirect: 'manual',
  });
}

async function login(role: Role): Promise<string> {
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: ACCOUNTS[role], password: PASSWORD }),
  });
  expect(res.status, `login ${role}`).toBe(200);
  const setCookie = res.headers.getSetCookie();
  expect(setCookie.length).toBeGreaterThan(0);
  return setCookie.map((c) => c.split(';')[0]).join('; ');
}

function pdfForm(name = `tc010-${RUN}.pdf`, content: Buffer = MINIMAL_PDF) {
  const form = new FormData();
  form.set(
    'file',
    new Blob([new Uint8Array(content)], { type: 'application/pdf' }),
    name
  );
  return form;
}

let uploadedFileId = '';
let keuanganRecipientId = '';

beforeAll(async () => {
  for (const role of Object.keys(ACCOUNTS) as Role[]) {
    cookies[role] = await login(role);
  }

  // Fixture: upload a real file, attach to a fresh Surat Masuk (unique suffix).
  const upload = await call('POST', '/api/uploads', {
    role: 'STAF_TU',
    body: pdfForm(),
  });
  expect(upload.status).toBe(201);
  uploadedFileId = (await upload.json()).fileAsset.id;

  const cats = await call('GET', '/api/letter-categories', { role: 'STAF_TU' });
  const categoryId = (await cats.json()).categories[0].id;

  const letterRes = await call('POST', '/api/letters', {
    role: 'STAF_TU',
    json: {
      letterType: 'MASUK',
      letterNumber: `TC010/${RUN}`,
      title: `TC-010 security fixture ${RUN}`,
      categoryId,
      senderOrRecipient: 'TC-010 Suite',
      letterDate: '2026-01-15',
      fileAssetId: uploadedFileId,
    },
  });
  expect(letterRes.status).toBe(201);
  const letterBody = await letterRes.json();
  const letterId: string = (letterBody.letter ?? letterBody).id;

  const depts = await call('GET', '/api/admin/departments', { role: 'ADMIN' });
  const deptList: Array<{ id: string; name: string }> = (await depts.json())
    .departments;
  const keuangan = deptList.find((d) => d.name === 'Bagian Keuangan');
  expect(keuangan, 'seeded Bagian Keuangan').toBeDefined();

  const disp = await call('POST', '/api/dispositions', {
    role: 'PIMPINAN',
    json: {
      letterId,
      recipientDepartmentIds: [keuangan!.id],
      instruction: `TC-010 tindak lanjut ${RUN}`,
    },
  });
  expect(disp.status).toBe(201);
  const dispBody = await disp.json();
  const recipients: Array<{ id: string; departmentId: string }> =
    dispBody.recipients ?? dispBody.disposition?.recipients;
  keuanganRecipientId = recipients.find(
    (r) => r.departmentId === keuangan!.id
  )!.id;
  expect(keuanganRecipientId).toBeTruthy();
});

describe('TC-010 unauthenticated access (Review Focus #1)', () => {
  const randomId = randomUUID();
  it.each([
    ['GET', '/api/letters'],
    ['GET', '/api/documents'],
    ['GET', '/api/dispositions'],
    ['GET', '/api/settings'],
    ['GET', `/api/files/${randomId}/preview`],
    ['GET', `/api/files/${randomId}/download`],
  ])('%s %s -> 401', async (method, path) => {
    const res = await call(method, path);
    expect(res.status).toBe(401);
  });

  it.each(['preview', 'download'])(
    'existing file %s -> 401 and never streams content',
    async (kind) => {
      const res = await call('GET', `/api/files/${uploadedFileId}/${kind}`);
      expect(res.status).toBe(401);
      expect(res.headers.get('content-type') ?? '').not.toContain('pdf');
      const text = await res.text();
      expect(text).not.toContain('%PDF');
    }
  );

  it('sanity: the same existing file is reachable by STAF_TU', async () => {
    const res = await call('GET', `/api/files/${uploadedFileId}/preview`, {
      role: 'STAF_TU',
    });
    expect(res.status).toBe(200);
    await res.arrayBuffer();
  });
});

describe('TC-010 privilege escalation on admin-only routes (Review Focus #2)', () => {
  const fakeId = randomUUID();
  // [method, path] — every verb each route file actually exports.
  const adminOnly: Array<[string, string]> = [
    ['GET', '/api/settings'],
    ['PATCH', '/api/settings'],
    ['GET', '/api/admin/users'],
    ['POST', '/api/admin/users'],
    ['PATCH', `/api/admin/users/${fakeId}`],
    // GET /api/admin/departments is intentionally open to any signed-in user
    // (disposition modal recipient picker); only mutating verbs are admin-only.
    ['POST', '/api/admin/departments'],
    ['PATCH', `/api/admin/departments/${fakeId}`],
    ['DELETE', `/api/admin/departments/${fakeId}`],
    ['GET', '/api/backups'],
    ['POST', '/api/backups/run'],
    ['POST', `/api/backups/${fakeId}/restore`],
    ['POST', `/api/backups/${fakeId}/retry`],
    ['POST', '/api/settings/ai-test'],
    ['POST', '/api/integrations/gdrive/disconnect'],
  ];
  const roles: Role[] = ['STAF_TU', 'PIMPINAN', 'BAGIAN'];
  const cases = roles.flatMap((role) =>
    adminOnly.map(([method, path]) => [role, method, path] as const)
  );

  it.each(cases)('%s %s %s -> 403', async (role, method, path) => {
    const hasBody = method !== 'GET' && method !== 'DELETE';
    const res = await call(method, path, {
      role,
      json: hasBody ? {} : undefined,
    });
    expect(res.status).toBe(403);
    await res.text();
  });

  it('unsupported verbs on admin-only routes never succeed for non-admins', async () => {
    for (const role of roles) {
      for (const method of ['PUT', 'DELETE']) {
        const res = await call(method, '/api/settings', { role });
        expect([403, 405]).toContain(res.status);
        await res.text();
      }
    }
  });
});

describe('TC-010 BAGIAN cannot write archive data', () => {
  it('POST /api/uploads -> 403', async () => {
    const res = await call('POST', '/api/uploads', {
      role: 'BAGIAN',
      body: pdfForm(),
    });
    expect(res.status).toBe(403);
  });

  it('POST /api/letters -> 403', async () => {
    const res = await call('POST', '/api/letters', {
      role: 'BAGIAN',
      json: {},
    });
    expect(res.status).toBe(403);
  });

  it('POST /api/dispositions -> 403', async () => {
    const res = await call('POST', '/api/dispositions', {
      role: 'BAGIAN',
      json: {},
    });
    expect(res.status).toBe(403);
  });
});

describe('TC-010 cross-department disposition access (Review Focus #3)', () => {
  it('BAGIAN Kepegawaian PATCH on a Keuangan recipient -> 403', async () => {
    const res = await call('PATCH', `/api/dispositions/${keuanganRecipientId}`, {
      role: 'BAGIAN',
      json: { status: 'DIPROSES', expectedVersion: 1 },
    });
    expect(res.status).toBe(403);
  });

  it('BAGIAN Kepegawaian GET on a Keuangan recipient -> 403', async () => {
    const res = await call('GET', `/api/dispositions/${keuanganRecipientId}`, {
      role: 'BAGIAN',
    });
    expect(res.status).toBe(403);
  });

  it('the Keuangan recipient is unchanged afterwards (version 1, BELUM_DIBACA)', async () => {
    const res = await call('GET', `/api/dispositions/${keuanganRecipientId}`, {
      role: 'PIMPINAN',
    });
    expect(res.status).toBe(200);
    const { disposition } = await res.json();
    expect(disposition.status).toBe('BELUM_DIBACA');
    expect(disposition.version).toBe(1);
  });
});

describe('TC-010 secret leakage', () => {
  it('ADMIN GET /api/settings never exposes gdrive token fields', async () => {
    const res = await call('GET', '/api/settings', { role: 'ADMIN' });
    expect(res.status).toBe(200);
    const raw = await res.text();
    const body = JSON.parse(raw);
    const keys = new Set<string>();
    const walk = (v: unknown) => {
      if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') {
        for (const [k, child] of Object.entries(v)) {
          keys.add(k);
          walk(child);
        }
      }
    };
    walk(body);
    expect(keys.has('gdriveRefreshTokenEnc')).toBe(false);
    expect(keys.has('gdriveAccessTokenEnc')).toBe(false);
    expect(raw).not.toContain('gdriveRefreshTokenEnc');
    expect(raw).not.toContain('gdriveAccessTokenEnc');
  });
});

describe('TC-010 upload content validation', () => {
  it('spoofed .pdf with non-PDF magic bytes -> 400', async () => {
    const res = await call('POST', '/api/uploads', {
      role: 'STAF_TU',
      body: pdfForm(
        `spoof-${RUN}.pdf`,
        Buffer.from('MZ\x90\x00 this is not a pdf, just an executable stub')
      ),
    });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('Format tidak didukung, hanya PDF atau JPG');
  });

  it('file over the configured limit -> 413', async () => {
    const res = await call('POST', '/api/uploads', {
      role: 'STAF_TU',
      body: pdfForm(`besar-${RUN}.pdf`, Buffer.alloc(40 * 1024 * 1024)),
    });
    expect(res.status).toBe(413);
    expect((await res.json()).code).toBe('FILE_TOO_LARGE');
  });
});

describe('security headers', () => {
  const expected = {
    'x-frame-options': 'SAMEORIGIN',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
  };

  it.each([
    ['page', '/login'],
    ['API route', '/api/auth/me'],
  ])('%s %s carries all three headers', async (_label, path) => {
    const res = await call('GET', path);
    for (const [name, value] of Object.entries(expected)) {
      expect(res.headers.get(name), name).toBe(value);
    }
    await res.text();
  });
});
