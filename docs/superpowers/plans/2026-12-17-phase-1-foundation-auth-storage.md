# Phase 1: Foundation, Database, Auth/RBAC, Storage & Upload Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the runnable foundation of e-Arsip: PostgreSQL + Drizzle schema & seed, Email/Password session authentication + 4-role RBAC (`src/proxy.ts`), pluggable StorageProvider (local filesystem + Google Drive OAuth 2.0), Ghostscript PDF compression + multi-file upload API, App Shell (`Sidebar` + `Header`), and global `Modal Upload`.

**Architecture:** Next.js 16 App Router (`cacheComponents: true`) backed by PostgreSQL 16 via Drizzle ORM. All server-side data access goes through typed service modules under `src/lib/`. Binary file storage is abstracted behind a `StorageProvider` interface so local dev and automated tests run without live Google credentials while production uses Google Drive API v3 with AES-256-GCM encrypted refresh tokens.

**Tech Stack:** Next.js 16.5.2, React 19.3.1, TypeScript 5, Tailwind CSS 4.3.3, `lucide-react`, `drizzle-orm`, `pg`, `drizzle-kit`, `bcryptjs`, `zod`, `googleapis`, `/usr/bin/gs` (Ghostscript), `vitest`.

**Spec:** [PRD.md](../../../PRD.md) (`FR-001`, `FR-002`, `FR-005`, `FR-016` backend enforcement, `FR-018` backend, `NFR-002`, `NFR-003`, `TC-002`) and [Master Roadmap](./2026-12-17-e-arsip-roadmap.md).

## Global Constraints

- Next.js 16.5.2: use `src/proxy.ts` exporting `proxy(request: NextRequest)` — NEVER create `middleware.ts`.
- `cacheComponents: true` is enabled in `next.config.ts`: wrap any Server Component reading `cookies()` or live DB data in `<Suspense>`.
- Valid upload formats: strictly `application/pdf` (`.pdf`, magic bytes `%PDF-`) and `image/jpeg` (`.jpg`/`.jpeg`, magic bytes `FF D8 FF`). Reject all other files both client-side and server-side.
- Max upload size is read dynamically from `system_settings.max_upload_size_mb` (default `25`).
- Ghostscript must be invoked via `execFile('/usr/bin/gs', args)` with no shell interpolation; temp files in OS temp dir must be cleaned up in `finally`.
- Copy & labels in Bahasa Indonesia matching PRD verbatim (`e-Arsip`, `Pengarsipan Surat`, `Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi`, `Pengaturan`, `Segera hadir`, `Upload`, etc.).

## Review Focus

1. **Spoofed file extension (`.exe`/`.txt` renamed to `.pdf` or `.jpg`)**: `validateFileBuffer()` MUST inspect magic bytes and reject with exact message `"Format tidak didukung, hanya PDF atau JPG"`.
2. **Corrupt or password-protected PDF during Ghostscript compression**: `compressPdf()` MUST fail cleanly with typed error `PdfCompressionError('PROTECTED_OR_CORRUPT')` and message `"File PDF terproteksi kata sandi atau rusak"`, never hanging or leaving temp files behind.
3. **Compressed PDF larger than original**: `compressPdf()` MUST compare byte lengths and return the original buffer with `isCompressed: false` when compressed size >= original size.
4. **Expired or tampered session cookie**: `getSessionUser()` MUST return `null`, ignore malformed tokens without throwing 500, and `src/proxy.ts` MUST redirect unauthenticated page requests to `/login`.
5. **Upload attempted while Google Drive is disconnected (when `STORAGE_DRIVER=gdrive`)**: `POST /api/uploads` MUST return HTTP `503` with `"Koneksi Google Drive terputus"` before attempting upload.

---

## File Structure Map

| File | Responsibility |
| --- | --- |
| `docker-compose.yml`, `.env.example`, `drizzle.config.ts`, `vitest.config.ts` | Local Postgres 16 container, env contract, Drizzle migrations, Vitest setup |
| `src/db/schema.ts` | Complete Drizzle PostgreSQL schema for all 14 tables & enums |
| `src/db/index.ts` | Singleton `pg.Pool` + Drizzle `db` instance |
| `src/db/seed.ts` | Idempotent seed: default departments, 4 role accounts, 7 letter categories, 6 document types, default `system_settings` |
| `src/lib/crypto.ts` | SHA-256 session token hashing, random token generator, AES-256-GCM encrypt/decrypt for OAuth tokens |
| `src/lib/auth/session.ts` | `createSession`, `getSessionUser`, `destroySession`, cookie helpers (`earsip_session`) |
| `src/lib/auth/rbac.ts` | Role enum helpers, `requireAuth()`, `requireRole(roles)` for Route Handlers & Server Components |
| `src/proxy.ts` | Next.js 16 Proxy redirecting unauthenticated requests on protected pages to `/login` |
| `src/lib/storage/types.ts` | `StorageProvider` interface (`upload`, `downloadStream`, `delete`, `getQuota`) |
| `src/lib/storage/local-provider.ts` | Local filesystem implementation under `LOCAL_STORAGE_DIR` (dev & tests) |
| `src/lib/storage/gdrive-provider.ts` | Google Drive API v3 OAuth 2.0 implementation targeting `/e-Arsip` folder |
| `src/lib/storage/index.ts` | Factory `getStorageProvider()` switching on `STORAGE_DRIVER` |
| `src/lib/upload/validate.ts` | Magic-byte + MIME + dynamic max-MB validator |
| `src/lib/upload/compress-pdf.ts` | Server-side Ghostscript PDF compressor with timeout, cleanup, and size guard |
| `src/lib/audit.ts` | `recordAuditLog()` helper writing to `audit_logs` |
| `src/app/api/auth/*` | `login/route.ts`, `logout/route.ts`, `me/route.ts` |
| `src/app/api/uploads/route.ts` | Multi-file / single-file multipart upload, validation, PDF compression, storage upload, `file_assets` insert |
| `src/app/api/files/[id]/preview/route.ts`, `download/route.ts`, `route.ts` | Authorized file stream preview, attachment download, and pending-file delete |
| `src/app/api/storage/quota/route.ts` | Quota endpoint feeding Sidebar & Pengaturan |
| `src/app/api/integrations/gdrive/*` | `connect/route.ts`, `callback/route.ts`, `disconnect/route.ts` |
| `src/app/login/page.tsx` | Login page (Email + Password) |
| `src/components/shell/AppShell.tsx`, `Sidebar.tsx`, `Header.tsx`, `QuotaWidget.tsx` | Persistent 248px Sidebar + 76px Header (`FR-001`, `FR-002`) |
| `src/components/upload/UploadModal.tsx`, `UploadModalContext.tsx` | Global multi-file drag-and-drop modal with live status states (`FR-005`) |
| `src/app/(app)/layout.tsx`, `src/app/(app)/page.tsx` | Authenticated layout with `<Suspense>` session boundary + placeholder Dashboard route ready for Phase 2 |

---

### Task 1: Project Dependencies, Docker Postgres, Drizzle & Vitest Setup

**Files:**
- Modify: `package.json`
- Create: `docker-compose.yml`
- Create: `.env.example`
- Create: `drizzle.config.ts`
- Create: `vitest.config.ts`
- Create: `src/db/index.ts`
- Test: `tests/unit/env-setup.test.ts`

**Interfaces:**
- Produces: `db` (Drizzle instance) and `pool` from `src/db/index.ts`; npm scripts `test`, `test:watch`, `db:generate`, `db:migrate`, `db:seed`.

- [ ] **Step 1: Install runtime and test dependencies**

Run:
```bash
npm install drizzle-orm pg bcryptjs zod lucide-react googleapis exceljs
npm install -D drizzle-kit @types/pg @types/bcryptjs vitest @vitest/coverage-v8 tsx
```
Expected: Exit code 0; `package.json` updated.

- [ ] **Step 2: Create `docker-compose.yml`, `.env.example`, `drizzle.config.ts`, and `vitest.config.ts`**

Pin these exact defaults:
- `docker-compose.yml`: service `postgres` using `postgres:16-alpine`, port `5432:5432`, DB `earsip`, user `earsip`, password `earsip_dev_password`, volume `earsip_pgdata`.
- `.env.example`: `DATABASE_URL`, `STORAGE_DRIVER=local`, `LOCAL_STORAGE_DIR=./.local-storage`, `ENCRYPTION_KEY` (64 hex chars), `GS_BINARY_PATH=/usr/bin/gs`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=http://localhost:3000/api/integrations/gdrive/callback`, `APP_URL=http://localhost:3000`.
- `drizzle.config.ts`: `schema: './src/db/schema.ts'`, `out: './drizzle'`, `dialect: 'postgresql'`.
- `vitest.config.ts`: path alias `@` -> `./src`, environment `node`.
- Add scripts to `package.json`: `"test": "vitest run"`, `"test:watch": "vitest"`, `"db:generate": "drizzle-kit generate"`, `"db:migrate": "drizzle-kit migrate"`, `"db:seed": "tsx src/db/seed.ts"`.

- [ ] **Step 3: Write failing test for `src/db/index.ts` export**

Create `tests/unit/env-setup.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { createDb } from '@/db';

describe('db factory', () => {
  it('throws when DATABASE_URL is missing', () => {
    expect(() => createDb('')).toThrow('DATABASE_URL is required');
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npx vitest run tests/unit/env-setup.test.ts`
Expected: FAIL (cannot resolve `@/db`).

- [ ] **Step 5: Implement `src/db/index.ts`**

Export `createDb(connectionString: string)` and lazy singleton `getDb()` + `db` using `pg.Pool` and `drizzle(pool)` (schema binding is added in Task 2 once `src/db/schema.ts` exists).

- [ ] **Step 6: Run test and verify pass**

Run: `npx vitest run tests/unit/env-setup.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json docker-compose.yml .env.example drizzle.config.ts vitest.config.ts src/db/index.ts tests/unit/env-setup.test.ts
git commit -m "chore: configure Postgres Docker, Drizzle ORM, and Vitest"
```

---

### Task 2: Complete Drizzle Database Schema & Idempotent Seed

**Files:**
- Create: `src/db/schema.ts`
- Modify: `src/db/index.ts` (pass `{ schema }` to `drizzle(pool, { schema })`)
- Create: `src/db/seed.ts`
- Create: `src/lib/normalize.ts`
- Test: `tests/unit/normalize.test.ts`

**Interfaces:**
- Produces:
  - Tables in `src/db/schema.ts`: `departments`, `users`, `sessions`, `fileAssets`, `letterCategories`, `letters`, `documentTypes`, `otherDocuments`, `dispositions`, `dispositionRecipients`, `notifications`, `backupJobs`, `systemSettings`, `auditLogs`.
  - Enums: `userRoleEnum` (`ADMIN`, `STAF_TU`, `PIMPINAN`, `BAGIAN`), `letterTypeEnum` (`MASUK`, `KELUAR`), `storageDriverEnum` (`LOCAL`, `GDRIVE`), `fileAssetStatusEnum` (`PENDING`, `ATTACHED`, `ORPHANED`), `dispositionStatusEnum` (`BELUM_DIBACA`, `DIPROSES`, `SELESAI`), `notificationTypeEnum` (`DISPOSITION_NEW`, `DISPOSITION_UPDATED`, `BACKUP_FAILED`), `backupTriggerEnum` (`OTOMATIS`, `MANUAL`, `PRE_RESTORE`), `backupStatusEnum` (`BERJALAN`, `BERHASIL`, `GAGAL`), `backupFrequencyEnum` (`DAILY`, `WEEKLY`, `MONTHLY`).
  - `normalizeLabel(value: string): string` in `src/lib/normalize.ts`.
  - `DEFAULT_AI_DATE_PROMPT` exported from `src/db/schema.ts` (exact Indonesian prompt from `PRD.md` lines 429).

- [ ] **Step 1: Write failing test for label normalization**

Create `tests/unit/normalize.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { normalizeLabel } from '@/lib/normalize';

describe('normalizeLabel', () => {
  it('trims, collapses whitespace, and lowercases Indonesian labels', () => {
    expect(normalizeLabel('  Nota   Dinas ')).toBe('nota dinas');
    expect(normalizeLabel('NOTA DINAS')).toBe('nota dinas');
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/normalize.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/normalize.ts`, `src/db/schema.ts`, and `src/db/seed.ts`**

Pin these exact seed records in `src/db/seed.ts` (using `onConflictDoNothing()` so reruns are safe):
- **Departments (5):** `Bagian Kepegawaian` (PIC: `Siti Rahma`), `Bagian Keuangan` (PIC: `Dedi Pratama`), `Bagian Umum` (PIC: `Budi Santoso`), `Bagian Perencanaan` (PIC: `Hendro Wijaya`), `Kepala Sub Bagian TU` (PIC: `Agus Salim`).
- **Default Users (4, password `Password123!` hashed with bcrypt cost 10):**
  - `admin@instansi.go.id` — `Administrator Sistem` (`ADMIN`)
  - `rina.tu@instansi.go.id` — `Rina Setiawati`, `Staf Tata Usaha` (`STAF_TU`)
  - `pimpinan@instansi.go.id` — `Drs. Ahmad Fauzi`, `Kepala Kantor` (`PIMPINAN`)
  - `kepegawaian@instansi.go.id` — `Siti Rahma`, `Kepala Bagian Kepegawaian` (`BAGIAN`, linked to `Bagian Kepegawaian`)
- **Letter Categories (7, exact from PRD `FR-008`):** `SK`, `Notulen`, `Nota Dinas`, `Undangan`, `Surat Tugas`, `Surat Edaran`, `Laporan`.
- **Document Types (6, exact from PRD `FR-011`):** `Proposal` (`indigo`), `Laporan` (`blue`), `SOP` (`emerald`), `Kontrak` (`amber`), `Notulen Internal` (`purple`), `Lainnya` (`slate`).
- **System Settings (`id: 'default'`):** `maxUploadSizeMb: 25`, `aiEnabled: false`, `aiDatePrompt: DEFAULT_AI_DATE_PROMPT`, `autoBackupEnabled: true`, `backupFrequency: 'DAILY'`, `backupTime: '02:00'`, `gdriveRootFolder: '/e-Arsip'`.
- Add indexes on `letters(letterType, deletedAt, recordedAt)`, `letters(letterNumber)`, `letters(letterDate)`, `otherDocuments(documentTypeId, deletedAt, recordedAt)`, `dispositionRecipients(departmentId, status)`, `notifications(userId, isRead)`.

- [ ] **Step 4: Generate Drizzle migration and verify tests + schema typecheck**

Run:
```bash
npx vitest run tests/unit/normalize.test.ts
npx drizzle-kit generate
npx tsc --noEmit
```
Expected: Test PASS, SQL migration generated under `drizzle/`, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/normalize.ts src/db/schema.ts src/db/seed.ts drizzle tests/unit/normalize.test.ts
git commit -m "feat: add Drizzle PostgreSQL schema, migrations, and seed data"
```

---

### Task 3: Crypto Helpers, Session Auth, RBAC & Next.js 16 Proxy

**Files:**
- Create: `src/lib/crypto.ts`
- Create: `src/lib/auth/session.ts`
- Create: `src/lib/auth/rbac.ts`
- Create: `src/lib/audit.ts`
- Create: `src/proxy.ts`
- Create: `src/app/api/auth/login/route.ts`
- Create: `src/app/api/auth/logout/route.ts`
- Create: `src/app/api/auth/me/route.ts`
- Test: `tests/unit/crypto-and-rbac.test.ts`

**Interfaces:**
- Produces:
  - `hashToken(raw: string): string`, `generateSessionToken(): string`, `encryptSecret(plaintext: string): string`, `decryptSecret(ciphertext: string): string` (`src/lib/crypto.ts`).
  - `SESSION_COOKIE_NAME = 'earsip_session'`, `SessionUser = { id: string; fullName: string; email: string; jobTitle: string; role: UserRole; departmentId: string | null }`.
  - `createSession(userId: string): Promise<{ token: string; expiresAt: Date }>`, `getSessionUser(): Promise<SessionUser | null>`, `destroyCurrentSession(): Promise<void>` (`src/lib/auth/session.ts`).
  - `requireApiSession(allowedRoles?: UserRole[]): Promise<{ user: SessionUser } | { response: NextResponse }>` and `canAccess(role: UserRole, permission: Permission): boolean` (`src/lib/auth/rbac.ts`).
  - `recordAuditLog(input: { actorUserId?: string | null; action: string; entityType: string; entityId: string; metadata?: Record<string, unknown> }): Promise<void>` (`src/lib/audit.ts`).

- [ ] **Step 1: Write failing tests for crypto round-trip, tampered ciphertext, and RBAC matrix**

Create `tests/unit/crypto-and-rbac.test.ts`:
```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { encryptSecret, decryptSecret, hashToken } from '@/lib/crypto';
import { canAccess } from '@/lib/auth/rbac';

describe('crypto & rbac', () => {
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  it('encrypts and decrypts OAuth refresh tokens with AES-256-GCM', () => {
    const encrypted = encryptSecret('refresh_token_secret_123');
    expect(encrypted).not.toContain('refresh_token_secret_123');
    expect(decryptSecret(encrypted)).toBe('refresh_token_secret_123');
  });

  it('rejects tampered ciphertext', () => {
    const encrypted = encryptSecret('secret');
    const tampered = encrypted.slice(0, -2) + 'ff';
    expect(() => decryptSecret(tampered)).toThrow();
  });

  it('hashes tokens deterministically', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).not.toBe('abc');
  });

  it('enforces RBAC matrix across all 4 roles', () => {
    expect(canAccess('ADMIN', 'settings:manage')).toBe(true);
    expect(canAccess('STAF_TU', 'settings:manage')).toBe(false);
    expect(canAccess('STAF_TU', 'letters:write')).toBe(true);
    expect(canAccess('PIMPINAN', 'letters:write')).toBe(false);
    expect(canAccess('PIMPINAN', 'dispositions:create')).toBe(true);
    expect(canAccess('BAGIAN', 'dispositions:create')).toBe(false);
    expect(canAccess('BAGIAN', 'dispositions:update_own')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/crypto-and-rbac.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `crypto.ts`, `rbac.ts`, `session.ts`, `audit.ts`, `src/proxy.ts`, and `/api/auth/*`**

Key details:
- `src/lib/auth/session.ts`: cookie `earsip_session`, `httpOnly: true`, `sameSite: 'lax'`, `secure: process.env.NODE_ENV === 'production'`, `path: '/'`, 7-day TTL; `getSessionUser()` checks `expiresAt > now` and `users.isActive === true`, returning `null` gracefully for missing/expired/invalid tokens (Review Focus #4).
- `src/proxy.ts`: export `proxy(request: NextRequest)` and `config.matcher` excluding `_next/static`, `_next/image`, `favicon.ico`, `/api/*`, and `/login`; redirect to `/login` when `earsip_session` cookie is absent, and redirect `/login` to `/` if cookie is present (actual DB session validation still happens server-side in `getSessionUser()`).
- `POST /api/auth/login`: validates `{ email, password }` via Zod, compares `bcryptjs.compare`, creates DB session, sets cookie, records `AUTH_LOGIN` audit log.
- `POST /api/auth/logout`: deletes session from DB, clears cookie.
- `GET /api/auth/me`: returns `{ user }` or `401`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```bash
npx vitest run tests/unit/crypto-and-rbac.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/crypto.ts src/lib/auth src/lib/audit.ts src/proxy.ts src/app/api/auth tests/unit/crypto-and-rbac.test.ts
git commit -m "feat: implement session auth, RBAC helpers, audit log, and Next.js 16 proxy"
```

---

### Task 4: StorageProvider (`local` + Google Drive OAuth 2.0) & Quota API

**Files:**
- Create: `src/lib/storage/types.ts`
- Create: `src/lib/storage/local-provider.ts`
- Create: `src/lib/storage/gdrive-provider.ts`
- Create: `src/lib/storage/index.ts`
- Create: `src/app/api/storage/quota/route.ts`
- Create: `src/app/api/integrations/gdrive/connect/route.ts`
- Create: `src/app/api/integrations/gdrive/callback/route.ts`
- Create: `src/app/api/integrations/gdrive/disconnect/route.ts`
- Test: `tests/unit/local-storage-provider.test.ts`

**Interfaces:**
- Produces:
  - `StorageProvider` interface:
    - `readonly driver: 'LOCAL' | 'GDRIVE'`
    - `upload(input: { buffer: Buffer; filename: string; mimeType: string; subfolder: string }): Promise<{ storageKey: string; storagePath: string }>`
    - `download(storageKey: string): Promise<{ buffer: Buffer; mimeType?: string }>`
    - `delete(storageKey: string): Promise<void>`
    - `getQuota(): Promise<{ connected: boolean; accountEmail: string | null; rootFolder: string; usedBytes: number; totalBytes: number; percent: number; lastSyncedAt: string | null }>`
  - `StorageDisconnectedError` class for HTTP 503 mapping (`"Koneksi Google Drive terputus"`).

- [ ] **Step 1: Write failing unit tests for `LocalStorageProvider`**

Create `tests/unit/local-storage-provider.test.ts`:
```ts
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LocalStorageProvider } from '@/lib/storage/local-provider';

describe('LocalStorageProvider', () => {
  let dir = '';
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('uploads, downloads, reports quota, and deletes a file cleanly', async () => {
    dir = mkdtempSync(join(tmpdir(), 'earsip-storage-'));
    const provider = new LocalStorageProvider(dir);
    const payload = Buffer.from('%PDF-1.4 test content');
    const uploaded = await provider.upload({
      buffer: payload,
      filename: 'surat.pdf',
      mimeType: 'application/pdf',
      subfolder: '2026/12',
    });
    expect(uploaded.storagePath).toContain('/e-Arsip/2026/12/');

    const downloaded = await provider.download(uploaded.storageKey);
    expect(downloaded.buffer.equals(payload)).toBe(true);

    const quota = await provider.getQuota();
    expect(quota.connected).toBe(true);
    expect(quota.usedBytes).toBeGreaterThanOrEqual(payload.length);

    await provider.delete(uploaded.storageKey);
    await expect(provider.download(uploaded.storageKey)).rejects.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/local-storage-provider.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `StorageProvider`, `LocalStorageProvider`, `GDriveStorageProvider`, and OAuth/Quota routes**

Key details:
- `LocalStorageProvider`: rejects path traversal (`..`), stores under `<baseDir>/<subfolder>/<uuid>-<sanitizedName>`, computes real directory byte usage against configurable mock quota (`15 GB` default).
- `GDriveStorageProvider`: reads encrypted refresh token from `system_settings`; if `gdriveConnected === false` or token missing, throws `StorageDisconnectedError('Koneksi Google Drive terputus')` (Review Focus #5); refreshes access token via `google.auth.OAuth2`, ensures `/e-Arsip` subfolder exists, uploads via `drive.files.create`, reads quota via `drive.about.get({ fields: 'storageQuota,user' })` and caches `gdriveQuotaUsedBytes` / `gdriveQuotaTotalBytes` / `gdriveLastSyncedAt`.
- `GET /api/integrations/gdrive/connect` (`ADMIN` only): generates OAuth consent URL with CSRF state cookie (`drive.file` + `drive.metadata.readonly` + `userinfo.email` + `access_type=offline`, `prompt=consent`).
- `GET /api/integrations/gdrive/callback` (`ADMIN` only): validates state, exchanges code, encrypts refresh/access tokens via `encryptSecret`, saves `gdriveConnected: true`, redirects to `/pengaturan?gdrive=connected`.
- `POST /api/integrations/gdrive/disconnect` (`ADMIN` only): clears encrypted tokens & sets `gdriveConnected: false` WITHOUT deleting any remote files (`FR-018` business rule), logs `GDRIVE_DISCONNECTED`.
- `GET /api/storage/quota` (any authenticated user): returns quota or graceful `{ connected: false, unavailable: true }` fallback (`FR-001` error rule).

- [ ] **Step 4: Run test and typecheck**

Run:
```bash
npx vitest run tests/unit/local-storage-provider.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/storage src/app/api/storage src/app/api/integrations tests/unit/local-storage-provider.test.ts
git commit -m "feat: add pluggable local & Google Drive OAuth storage providers"
```

---

### Task 5: File Validation, Ghostscript PDF Compression & Upload/File APIs (`TC-002`)

**Files:**
- Create: `src/lib/upload/validate.ts`
- Create: `src/lib/upload/compress-pdf.ts`
- Create: `src/app/api/uploads/route.ts`
- Create: `src/app/api/files/[id]/preview/route.ts`
- Create: `src/app/api/files/[id]/download/route.ts`
- Create: `src/app/api/files/[id]/route.ts`
- Test: `tests/unit/upload-pipeline.test.ts`

**Interfaces:**
- Produces:
  - `validateUploadedFile(input: { buffer: Buffer; filename: string; mimeType: string; maxUploadSizeMb: number }): { ok: true; detectedMime: 'application/pdf' | 'image/jpeg' } | { ok: false; code: 'INVALID_FORMAT' | 'FILE_TOO_LARGE'; message: string }`
  - `compressPdfBuffer(inputBuffer: Buffer): Promise<{ buffer: Buffer; originalSizeBytes: number; storedSizeBytes: number; isCompressed: boolean }>`
  - `POST /api/uploads` returning `{ fileAsset: { id, originalFilename, mimeType, originalSizeBytes, storedSizeBytes, isCompressed, storagePath } }` (status `201`) or structured error (`400`/`413`/`422`/`503`).

- [ ] **Step 1: Write failing tests covering magic bytes, size limits, corrupt PDF, and size-guard**

Create `tests/unit/upload-pipeline.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { validateUploadedFile } from '@/lib/upload/validate';
import { compressPdfBuffer, PdfCompressionError } from '@/lib/upload/compress-pdf';

describe('validateUploadedFile', () => {
  it('accepts valid PDF magic bytes within limit', () => {
    const res = validateUploadedFile({
      buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF'),
      filename: 'sk.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 25,
    });
    expect(res).toEqual({ ok: true, detectedMime: 'application/pdf' });
  });

  it('accepts valid JPEG magic bytes for .jpg and .jpeg', () => {
    const res = validateUploadedFile({
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      filename: 'foto.jpeg',
      mimeType: 'image/jpeg',
      maxUploadSizeMb: 25,
    });
    expect(res).toEqual({ ok: true, detectedMime: 'image/jpeg' });
  });

  it('rejects spoofed .pdf containing non-PDF bytes (Review Focus #1)', () => {
    const res = validateUploadedFile({
      buffer: Buffer.from('MZ\x90\x00not a pdf'),
      filename: 'malware.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 25,
    });
    expect(res).toEqual({
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
    });
  });

  it('rejects files exceeding dynamic maxUploadSizeMb with exact message', () => {
    const big = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(2 * 1024 * 1024)]);
    const res = validateUploadedFile({
      buffer: big,
      filename: 'besar.pdf',
      mimeType: 'application/pdf',
      maxUploadSizeMb: 1,
    });
    expect(res).toEqual({
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: 'Ukuran terlalu besar, maks. 1 MB',
    });
  });
});

describe('compressPdfBuffer', () => {
  it('throws PdfCompressionError on corrupt PDF without leaking temp files (Review Focus #2)', async () => {
    await expect(compressPdfBuffer(Buffer.from('%PDF-corrupt-garbage'))).rejects.toThrow(
      PdfCompressionError
    );
  });

  it('keeps original buffer when compressed PDF is not smaller (Review Focus #3)', async () => {
    const minimalPdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Count 1/Kids[3 0 R]>>endobj\n3 0 obj<</Type/Page/MediaBox[0 0 200 200]/Parent 2 0 R>>endobj\nxref\n0 4\n0000000000 65535 f \n0000000009 00000 n \n0000000056 00000 n \n0000000111 00000 n \ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF'
    );
    const result = await compressPdfBuffer(minimalPdf);
    expect(result.storedSizeBytes).toBeLessThanOrEqual(result.originalSizeBytes);
    if (!result.isCompressed) {
      expect(result.buffer.equals(minimalPdf)).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/upload-pipeline.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `validate.ts`, `compress-pdf.ts`, and Upload/File routes**

Key details:
- `compressPdfBuffer`: writes temp input/output in `mkdtemp`, invokes `execFile(process.env.GS_BINARY_PATH || '/usr/bin/gs', ['-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.4', '-dPDFSETTINGS=/ebook', '-dNOPAUSE', '-dQUIET', '-dBATCH', '-dSAFER', `-sOutputFile=${outPath}`, inPath], { timeout: 30_000 })`, always cleans temp dir in `finally`, compares sizes and returns original if `out.length >= in.length`.
- `POST /api/uploads`: requires `ADMIN` or `STAF_TU`; reads `maxUploadSizeMb` from `system_settings`; runs `validateUploadedFile`; compresses if PDF; uploads via `getStorageProvider()`; inserts `file_assets` with `status: 'PENDING'`. On DB insert failure, calls `storage.delete(storageKey)` (orphan cleanup `FR-007`).
- `GET /api/files/[id]/preview` & `/download`: requires authenticated session; streams file with `Content-Type` and `Content-Disposition: inline` (preview) or `attachment; filename="..."` (download) + `X-Content-Type-Options: nosniff`.
- `DELETE /api/files/[id]`: requires `ADMIN`/`STAF_TU`; only deletes `PENDING` unattached files (deletes from storage + DB).

- [ ] **Step 4: Run tests and verify pass**

Run:
```bash
npx vitest run tests/unit/upload-pipeline.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/upload src/app/api/uploads src/app/api/files tests/unit/upload-pipeline.test.ts
git commit -m "feat: implement file validation, Ghostscript PDF compression, and upload/file routes"
```

---

### Task 6: Design Tokens, Login Page, App Shell (`FR-001`, `FR-002`) & Global Modal Upload (`FR-005`)

**Files:**
- Modify: `src/app/layout.tsx`, `src/app/globals.css`
- Create: `src/app/login/page.tsx`
- Create: `src/components/shell/Sidebar.tsx`
- Create: `src/components/shell/Header.tsx`
- Create: `src/components/shell/QuotaWidget.tsx`
- Create: `src/components/shell/AppShell.tsx`
- Create: `src/components/upload/batch-summary.ts`
- Create: `src/components/upload/UploadModalContext.tsx`
- Create: `src/components/upload/UploadModal.tsx`
- Create: `src/app/(app)/layout.tsx`
- Modify: `src/app/page.tsx` -> move into `src/app/(app)/page.tsx` (placeholder Dashboard authenticated view ready for Phase 2)
- Test: `tests/unit/upload-modal-state.test.ts`

**Interfaces:**
- Produces:
  - `useUploadModal(): { openUploadModal: () => void; uploadedQueue: UploadedFileAsset[]; setUploadedQueue: ...; clearQueue: () => void }` (consumed by Phase 2 `Tambah Arsip Surat` & `Tambah Dokumen Lain` drawers for `Lanjut isi detail ->`).
  - `summarizeUploadBatch(items: UploadQueueItem[]): string` (pure helper producing `"1 berhasil · 1 diproses · 2 gagal"` exact copy per `AC-003.5`).

- [ ] **Step 1: Write failing unit test for upload batch summary copy (`AC-003.5`)**

Create `tests/unit/upload-modal-state.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { summarizeUploadBatch } from '@/components/upload/batch-summary';

describe('summarizeUploadBatch', () => {
  it('formats exact batch summary string from PRD AC-003.5', () => {
    const summary = summarizeUploadBatch([
      { status: 'success' },
      { status: 'compressing' },
      { status: 'error' },
      { status: 'error' },
    ]);
    expect(summary).toBe('1 berhasil · 1 diproses · 2 gagal');
  });

  it('omits zero-count segments cleanly', () => {
    expect(summarizeUploadBatch([{ status: 'success' }, { status: 'success' }])).toBe('2 berhasil');
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/upload-modal-state.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement Plus Jakarta Sans styling, Login page, App Shell, and Modal Upload**

Pin these exact UI & Next.js 16 details:
- `src/app/layout.tsx`: load `Plus_Jakarta_Sans` (`next/font/google`) and set `lang="id"`, metadata title `"e-Arsip — Pengarsipan Surat"`.
- `src/app/(app)/layout.tsx`: wrap dynamic `getSessionUser()` + Sidebar badge/quota loader inside `<Suspense fallback={...}>` (required by `cacheComponents: true`). Redirect to `/login` if `!user`.
- `Sidebar.tsx` (`w-[248px] shrink-0`):
  - Brand: `e-Arsip` / `Pengarsipan Surat`.
  - 6 active items: `Dashboard` (`/`), `Arsip Surat` (`/arsip-surat`), `Dokumen Lain` (`/dokumen-lain`), `Pencarian` (`/pencarian`), `Disposisi` (`/disposisi`, red badge when `unreadDispositionCount > 0`), `Pengaturan` (`/pengaturan`, shown only for `ADMIN`).
  - Active item styling: `bg-[#eef2ff] text-[#4338ca]` + right dot `bg-[#4f46e5]`.
  - Locked section `Modul lain` + chip `Segera hadir`: `Administrasi` (`Agenda, jadwal & usulan rapat`), `Manajemen Proyek`, `Inventaris` — rendered as non-clickable `<div aria-disabled="true">` with lock icon (`AC-002.2`).
  - `QuotaWidget`: shows `"X,X GB dari Y GB terpakai"` + progress bar or `"Kuota tidak tersedia"` on error.
  - Profile card: initials avatar, `user.fullName`, `user.jobTitle`, and `Logout` button calling `POST /api/auth/logout`.
- `Header.tsx` (`h-[76px]`):
  - Global quick search `"Cari judul surat atau dokumen..."` with `Ctrl K` badge; keyboard listener for `Ctrl+K`/`Cmd+K` focuses input; `Enter` navigates to `/pencarian?q=<encoded>`.
  - Bell notification icon (popover wired in Phase 3).
  - Primary `Upload` button (shown for `ADMIN` and `STAF_TU`) opens `UploadModal`.
- `UploadModal.tsx`:
  - Drag-and-drop & file picker supporting multi-file PDF/JPG.
  - Client-side pre-check + `POST /api/uploads` per file showing exact states: `Terpilih`, `Mengompres PDF… XX%` (indeterminate/simulated progress during server compression), `Berhasil diunggah ke Google Drive`, or `Gagal` with exact PRD error messages + `Coba ulang` / remove `×`.
  - Footer shows `summarizeUploadBatch`, `Batal`, destination toggle (`Arsip Surat` / `Dokumen Lain`), and `Lanjut isi detail ->` (enabled when `>= 1` success and `0` in-progress).

- [ ] **Step 4: Run tests, lint, and production build verification**

Run:
```bash
npx vitest run
npm run lint
npm run build
```
Expected: All unit tests PASS, lint 0 errors, Next.js 16 production build succeeds (confirming zero `cacheComponents` / `<Suspense>` errors).

- [ ] **Step 5: Commit**

```bash
git add src/app src/components tests/unit/upload-modal-state.test.ts
git commit -m "feat: add Plus Jakarta Sans theme, login page, App Shell, and global Upload Modal"
```

---

## Phase 1 Exit Verification

Before starting Phase 2, verify locally with Docker Postgres running:
1. `docker compose up -d && npm run db:migrate && npm run db:seed`
2. `npm run dev` -> visit `http://localhost:3000` -> redirects to `/login` -> sign in as `rina.tu@instansi.go.id` / `Password123!` -> lands on Dashboard shell with Sidebar, Quota widget, and Header.
3. Press `Ctrl+K` (focuses search), click locked `Administrasi` item (does not navigate), click `Upload` -> drop 1 valid PDF, 1 JPG, 1 `.xlsx` -> observe `Berhasil` vs `Format tidak didukung, hanya PDF atau JPG` and batch summary.
