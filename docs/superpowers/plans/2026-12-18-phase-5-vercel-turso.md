# Phase 5: Vercel Deployment + Turso (libSQL/SQLite) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run e-Arsip on Vercel with Turso (remote libSQL, SQLite-compatible) as its database, replacing PostgreSQL, `pg_dump`/`pg_restore`, Ghostscript-in-container, the long-running `node-cron` worker and the Docker production stack.

**Architecture:**
- The Drizzle schema moves from `pg-core` to `sqlite-core` and connects through `@libsql/client`. Turso (`libsql://…`) is used in production, and local/test runs use `file:` databases.
- Every Postgres-only SQL construct is ported. Backup and restore become application-level gzip JSON snapshots, guarded by a DB lock table, because serverless instances share no memory.
- Scheduled work becomes Vercel Cron route handlers.
- Uploads go browser → Vercel Blob (client upload) → `/api/uploads` ingest → Google Drive, which bypasses Vercel's 4.5 MB request-body limit.

**Tech Stack:** Next.js 16.5.2 on Vercel, Drizzle ORM 0.45 (`drizzle-orm/libsql`, `drizzle-orm/sqlite-core`), `@libsql/client`, drizzle-kit (`dialect: 'turso'`), `@vercel/blob`, Vercel Cron, vitest, Playwright.

**Spec:** [PRD.md](../../../PRD.md), [Master Roadmap](./2026-12-17-e-arsip-roadmap.md), and Phase 4 plan [2026-12-17-phase-4-hardening-security-release.md](./2026-12-17-phase-4-hardening-security-release.md). This plan deviates from the spec on purpose in the points listed under "Decisions needing approval".

## Decisions needing approval (before execution)

1. **Fresh database, no data migration.** Production has never run, so the Postgres migrations are replaced by one new SQLite baseline and no Postgres → Turso data copy is written. If wrong: add a one-off export/import task.
2. **Uploads use Vercel Blob as a transit buffer.** Vercel Functions reject request bodies over 4.5 MB, and the PRD default upload limit is 25 MB. The browser uploads to Blob, then the server ingests the file, validates it, stores it in Google Drive and deletes the Blob. This needs a Vercel Blob store (`BLOB_READ_WRITE_TOKEN`). The alternative is a hard 4 MB cap.
3. **PDF compression is off on Vercel.** The Vercel runtime has no Ghostscript, so `PDF_COMPRESSION=off` stores PDFs uncompressed with `isCompressed=false`. Compression stays available wherever `gs` exists. This deviates from PRD G-04.
4. **Cron cadence depends on the Vercel plan.** Hobby allows one run per day, so `vercel.json` ships with daily schedules: backup at `0 19 * * *` UTC (02:00 WIB) and cleanup at `0 20 * * *` UTC. With the "due since" matching in Task 5, a backup time other than 02:00 fires on the next cron run. On Vercel Pro, switch the backup schedule to hourly (`0 * * * *`).
5. **The Docker/Postgres production stack is removed.** This covers `Dockerfile`, `docker-compose.prod.yml`, `.env.production.example`, `scripts/build-workers.mjs`, `src/workers/scheduler.ts` and the e2e `pg_dump` wrapper. The dev `docker-compose.yml` is removed too, since nothing needs Postgres anymore. All of it stays in git history.
6. **Search becomes case-insensitive ASCII `LIKE`.** SQLite has no `ILIKE`, so search uses `lower(col) LIKE lower(?)`. Non-ASCII case folding (e.g. `É`) is lost, which is acceptable for Indonesian text.

## Global Constraints

- Branch `feat/phase-5-vercel-turso` from `feat/phase-4-hardening-release`.
- `DATABASE_URL` is `libsql://<db>.turso.io` in prod and `file:./.data/dev.db` locally. `DATABASE_AUTH_TOKEN` is required whenever the URL scheme is `libsql:` or `https:`.
- IDs stay UUID strings (`text` primary key, default `crypto.randomUUID()`), so API contracts and URLs do not change.
- Timestamps are stored as `integer({ mode: 'timestamp_ms' })`, so they round-trip as JS `Date`. Every "date in Asia/Jakarta" comparison is computed in JS (`APP_TIMEZONE || 'Asia/Jakarta'`) and passed in as UTC instant bounds.
- No in-memory cross-request state for correctness. Locks live in the DB.
- Every cron route requires `Authorization: Bearer ${CRON_SECRET}` and returns `401` otherwise.
- No API status codes, response shapes or UI copy change, except the GoogleDriveCard and upload notes required by Decisions 2–3.
- Final gate: `npx vitest run`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, `npm run test:integration` and `npm run test:e2e` all pass. None of them may need Docker or Postgres.

## Review Focus

1. **Two serverless instances start a backup or restore at the same time.** Exactly one wins and the other gets `BackupInProgressError` (HTTP 409). A crashed holder's lock expires after `LOCK_TTL_MS = 15 * 60_000`. *(Task 4 test)*
2. **A restore fails halfway.** The snapshot import runs in one transaction, so a failure leaves the database exactly as it was before. The PRE_RESTORE snapshot is still taken first. *(Task 4 test)*
3. **A date filter at the Jakarta midnight boundary.** A record at `2026-12-17T17:30:00Z` (00:30 WIB on 12-18) matches `dateFrom=2026-12-18` and does not match `dateTo=2026-12-17`. *(Task 3 test)*
4. **A concurrent attach and orphan cleanup on the same file.** The row ends either ATTACHED with its file kept, or deleted with its file deleted, never in a mixed state. Immediate transactions replace `FOR UPDATE`. *(Task 2 test)*
5. **A cron route called without or with a wrong `CRON_SECRET`.** It returns `401` and runs no job. *(Task 5 test)*

---

## File Structure Map

| File | Responsibility |
| --- | --- |
| `src/db/schema.ts` | `sqlite-core` schema (same tables/columns/names), plus a new `jobLocks` table |
| `src/db/index.ts` | `createDb(url, authToken?)` via `@libsql/client`; `Database` type = `LibSQLDatabase<typeof schema>` |
| `drizzle.config.ts`, `drizzle/` | `dialect: 'turso'`; the PG migrations are deleted and a fresh `0000_*.sql` baseline is generated |
| `src/db/{migrate,bootstrap,seed}.ts` | libSQL migrator; bootstrap and seed unchanged in behaviour |
| `src/lib/db/locks.ts` | `acquireJobLock` / `releaseJobLock` on `job_locks` |
| `src/lib/db/tx.ts` | `withImmediateTx(fn)`, a write-locking transaction helper that replaces `.for('update')` |
| `src/lib/time/jakarta.ts` | `jakartaDayRangeUtc(dateStr)` → `{ start: Date; endExclusive: Date }` |
| `src/lib/archive/search.ts` (+ letters, other-documents, dashboard, categories, document-types) | SQLite-portable queries |
| `src/lib/backup/snapshot.ts` | `createSnapshot(db): Promise<Buffer>` / `restoreSnapshot(db, buf): Promise<void>` |
| `src/lib/backup/engine.ts` | Uses snapshot + DB lock; pg tool code removed |
| `src/app/api/cron/backup/route.ts`, `src/app/api/cron/cleanup-orphans/route.ts`, `vercel.json` | Vercel Cron |
| `src/app/api/uploads/blob-token/route.ts`, `src/app/api/uploads/route.ts`, `src/components/upload/UploadModal.tsx` | Blob client upload + ingest |
| `tests/support/test-db.ts` | `createTestDb(): Promise<{ db; url; cleanup }>` (migrated temp `file:` DB) |
| `docs/DEPLOY-VERCEL.md` | Turso + Vercel + Blob + Google OAuth + cron setup, env table |

---

### Task 1: SQLite schema, libSQL client, baseline migration, test DB helper

**Files:**
- Modify: `package.json` (add `@libsql/client`; remove `pg`, `@types/pg`; scripts `db:migrate` = `tsx src/db/migrate.ts`, `db:generate` unchanged), `drizzle.config.ts`, `src/db/schema.ts`, `src/db/index.ts`, `src/db/migrate.ts`, `.env.example`, `.gitignore` (`.data/`)
- Delete: `drizzle/0000_red_the_renegades.sql`, `drizzle/meta/*`, then generate a new baseline
- Create: `tests/support/test-db.ts`, `tests/unit/schema-sqlite.test.ts`

**Interfaces:**
- Produces:
  - `createDb(url: string, authToken?: string): Database`
  - `getDb(): Database` (reads `DATABASE_URL`, `DATABASE_AUTH_TOKEN`)
  - `type Database = LibSQLDatabase<typeof schema> & { $client: Client }`
  - `createTestDb(): Promise<{ db: Database; url: string; cleanup: () => Promise<void> }>`, which migrates a temp `file:` DB from `./drizzle`
  - Table `jobLocks`: `name` text PK, `token` text not null, `acquiredAt` timestamp_ms, `expiresAt` timestamp_ms
- Type mapping:
  - `pgEnum` → `text({ enum: [...] })`, with the same exported `*Enum.enumValues` arrays kept as `const` tuples so existing `UserRole` etc. types still resolve
  - `uuid().defaultRandom()` → `text().$defaultFn(() => crypto.randomUUID())`
  - `timestamp({withTimezone}).defaultNow()` → `integer({ mode: 'timestamp_ms' }).$defaultFn(() => new Date())`
  - `boolean` → `integer({ mode: 'boolean' })`
  - `jsonb` → `text({ mode: 'json' })`
  - `bigint({mode:'number'})` → `integer()`
- All unique constraints, FKs and indexes are kept.

- [ ] **Step 1: Write `tests/unit/schema-sqlite.test.ts`.** Using `createTestDb()`:
  - Insert a department and an ADMIN user, then read them back.
  - `expect(user.id).toMatch(/^[0-9a-f-]{36}$/)`; `expect(user.createdAt).toBeInstanceOf(Date)`; `expect(user.isActive).toBe(true)`.
  - Insert an audit log with `metadata: { a: 1 }` and read back `{ a: 1 }`.
  - Inserting a duplicate `users.email` rejects.
  - Inserting a `system_settings` row with only `id: 'default'` yields `maxUploadSizeMb === 25`, `backupTime === '02:00'` and `autoBackupEnabled === true`.
- [ ] **Step 2:** Run `npx vitest run tests/unit/schema-sqlite.test.ts`. Expected: FAIL (`createTestDb` is missing).
- [ ] **Step 3:** Port the schema, client, `drizzle.config.ts` (`dialect: 'turso'`, `dbCredentials: { url, authToken }`) and `migrate.ts` (`drizzle-orm/libsql/migrator`). Delete the PG migrations and run `npx drizzle-kit generate`, which produces one baseline `drizzle/0000_*.sql`. Write `createTestDb` (`mkdtemp` + `file:` URL + `migrate`).
- [ ] **Step 4:** Run `npx vitest run tests/unit/schema-sqlite.test.ts` and `npx tsc --noEmit`. Expected: the new test PASSes. Type errors elsewhere are expected and are fixed in Tasks 2–3, so record their count in the report.
- [ ] **Step 5:** Commit: `feat: move schema to sqlite-core with libSQL client and fresh baseline migration`.

### Task 2: Port write paths — locks, transactions, admin/letters/documents/dispositions/cleanup

**Files:**
- Create: `src/lib/db/tx.ts`, `src/lib/db/locks.ts`, `tests/unit/db-locks-and-tx.test.ts`
- Modify: every non-search file that uses `.for('update')`, `ilike(`, `sql\``, `now()` or `.returning()` semantics that differ: `src/lib/archive/letters.ts`, `src/lib/archive/other-documents.ts`, `src/lib/admin/users-departments.ts`, `src/lib/dispositions/service.ts`, `src/lib/notifications/service.ts`, `src/lib/archive/categories.ts`, `src/lib/archive/document-types.ts`, `src/lib/auth/session.ts`, `src/lib/storage/gdrive-*.ts`, `src/lib/upload/cleanup-orphans.ts`, `src/lib/backup/stale-jobs.ts`, `src/lib/backup/auto-backup-tick.ts`, and the related `tests/unit/*`

**Interfaces:**
- Produces:
  - `withImmediateTx<T>(db: Database, fn: (tx: DbTx) => Promise<T>): Promise<T>`, which calls `db.transaction(fn, { behavior: 'immediate' })`
  - `acquireJobLock(db: Database, name: 'backup', ttlMs?: number): Promise<string | null>`, which returns a token or null when the lock is held and unexpired. It is implemented as a single `INSERT … ON CONFLICT(name) DO UPDATE SET token=excluded.token, acquired_at=…, expires_at=… WHERE job_locks.expires_at < :now RETURNING token`.
  - `releaseJobLock(db: Database, name: 'backup', token: string): Promise<void>`, which deletes the lock only where the token matches.
  - `LOCK_TTL_MS = 15 * 60_000`

- [ ] **Step 1: Write `tests/unit/db-locks-and-tx.test.ts`** on `createTestDb()`:
  - Two `acquireJobLock` calls: the first returns a string and the second returns `null`.
  - After `releaseJobLock(token)`, a third call returns a string.
  - With `ttlMs = 1` and a 5 ms wait, a second acquire succeeds (the expired lock is taken over).
  - `releaseJobLock` with a wrong token leaves the lock held.
  - Review Focus #4:
    - Insert a stale PENDING `file_asset`.
    - Run `cleanupOrphanedUploads(24)` and an attach (`UPDATE … SET status='ATTACHED' WHERE id=? AND status='PENDING'` inside `withImmediateTx`) concurrently via `Promise.all`.
    - Assert either (row ATTACHED and fake `storage.delete` not called) or (row gone and `storage.delete` called once).
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement `tx.ts`/`locks.ts`, then port the listed modules:
  - Replace `.for('update')` with `withImmediateTx`.
  - Replace `ilike(col, p)` with `` sql`lower(${col}) LIKE lower(${p})` `` (Decision 6).
  - Replace `now()` with a JS `new Date()` parameter.
  - Replace `::int` casts with `CAST(… AS INTEGER)`.
  - Keep the FK-violation detection working for libSQL (`SQLITE_CONSTRAINT_FOREIGNKEY` / message `FOREIGN KEY constraint failed`).
  - Enable `PRAGMA foreign_keys = ON` in `createDb`.
  - Update the unit tests that asserted rendered PG SQL so they assert behaviour against `createTestDb()` instead.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: all tests pass except search/dashboard (Task 3). Record that list in the report.
- [ ] **Step 5:** Commit: `feat: port write paths to libSQL with immediate transactions and DB job locks`.

### Task 3: Port read paths — search, dashboard, pagination, Jakarta dates

**Files:**
- Create: `src/lib/time/jakarta.ts`, `tests/unit/jakarta-time.test.ts`
- Modify: `src/lib/archive/search.ts`, `src/lib/archive/dashboard.ts`, `src/lib/archive/letters.ts` (list/count), `src/lib/archive/other-documents.ts` (list/count), `tests/unit/search-and-dashboard.test.ts`

**Interfaces:**
- Produces:
  - `jakartaDayRangeUtc(date: string /* YYYY-MM-DD */, tz?: string): { start: Date; endExclusive: Date }`
  - `toJakartaDateString(d: Date, tz?: string): string`
- `searchArchives` keeps its signature and output (`page` clamped, `effectiveDate` as `YYYY-MM-DD` in Jakarta). `effectiveDate` is computed in JS from the timestamp, not with `to_char`.

- [ ] **Step 1: Write the tests.**
  - `jakartaDayRangeUtc('2026-12-18')` → `start = 2026-12-17T17:00:00.000Z` and `endExclusive = 2026-12-18T17:00:00.000Z`.
  - `toJakartaDateString(new Date('2026-12-17T17:30:00Z')) === '2026-12-18'`.
  - On `createTestDb()`, for an other-document `recordedAt = 2026-12-17T17:30:00Z` (Review Focus #3):
    - `searchArchives({ dateFrom: '2026-12-18' })` includes it.
    - `searchArchives({ dateTo: '2026-12-17' })` excludes it.
  - Searching `query: 'memo'` matches a title of `'MEMO Pimpinan'`.
  - 25 rows with `page: 99, pageSize: 10` → `page === 3` and 5 items.
  - Dashboard counters on an empty DB are all `0`.
- [ ] **Step 2:** Run the tests. Expected: FAIL.
- [ ] **Step 3: Port the queries.**
  - `AT TIME ZONE … ::date` comparisons become `recorded_at >= start AND recorded_at < endExclusive`, using millisecond integers.
  - `GREATEST` becomes `MAX` (scalar).
  - `CEIL(x::numeric / n)` becomes `((x + n - 1) / n)` in integer arithmetic.
  - Drop `::text`/`::uuid` casts.
  - "This month" boundaries on the dashboard are computed in JS for Asia/Jakarta.
- [ ] **Step 4:** Run `npx vitest run`, `npx tsc --noEmit` and `npm run lint`. Expected: all PASS, 0 TS errors.
- [ ] **Step 5:** Commit: `feat: port search and dashboard queries to SQLite with Jakarta day ranges`.

### Task 4: Backup/restore as libSQL snapshots with DB lock

**Files:**
- Create: `src/lib/backup/snapshot.ts`, `tests/unit/backup-snapshot.test.ts`
- Modify: `src/lib/backup/engine.ts` (remove `dumpDb`/`restoreDb`/`sanitizePgToolError`/`execFile`/in-memory lock; use `acquireJobLock(db,'backup')`), `src/lib/backup/restore-flow.ts`, `tests/unit/backup-restore-engine.test.ts`

**Interfaces:**
- Produces:
  - `createSnapshot(db: Database): Promise<Buffer>`. It returns gzip JSON `{ format: 'earsip-snapshot', version: 1, createdAt: ISO, tables: Record<tableName, Row[]> }` for every schema table except `job_locks` and `sessions`.
  - `restoreSnapshot(db: Database, snapshot: Buffer): Promise<void>`. It validates `format`/`version` (otherwise `BackupValidationError('Format file backup tidak valid')`).
  - Backup filename: `earsip-backup-YYYYMMDD-HHmmss.json.gz`, formatted in Jakarta time.
- Restore algorithm:
  - In one `withImmediateTx`, set `PRAGMA defer_foreign_keys = ON`.
  - Delete the tables in reverse dependency order, then insert in dependency order, preserving IDs.
  - Afterwards, keep the existing `backup_jobs` reconciliation.

- [ ] **Step 1: Write `tests/unit/backup-snapshot.test.ts`** on `createTestDb()`:
  - **Round trip:** seed a user, letter, disposition and audit log, then snapshot. Mutate the DB (delete the letter, add a user), then restore. The DB equals the original set, with the same IDs, Dates and JSON values.
  - **Review Focus #2:** a snapshot whose second table contains a row violating NOT NULL makes `restoreSnapshot` reject, and the DB is byte-for-byte unchanged (compare `createSnapshot` before and after).
  - **Bad input:** gzip of `{}` → `BackupValidationError`.
  - **Review Focus #1:**
    - Call `runBackupJob` twice concurrently with a slow fake storage.
    - Exactly one fulfils and the other rejects with `BackupInProgressError`.
    - After both settle, `job_locks` is empty.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement the snapshot and rewire `runBackupJob`, `retryBackupJob` and `restoreFromBackup` (PRE_RESTORE snapshot → restore → reconcile) to use snapshots and the DB lock. Restore must keep its own lock across the PRE_RESTORE backup by passing the token, replacing `_lockToken: symbol`. Delete the pg-tool unit tests and port the remaining engine tests.
- [ ] **Step 4:** Run `npx vitest run` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: replace pg_dump backups with libSQL snapshots and DB-backed job lock`.

### Task 5: Vercel Cron routes replace the scheduler worker

**Files:**
- Create: `src/app/api/cron/backup/route.ts`, `src/app/api/cron/cleanup-orphans/route.ts`, `src/lib/cron/auth.ts`, `vercel.json`, `tests/unit/cron-routes.test.ts`
- Modify: `src/lib/backup/schedule-matcher.ts`, `src/lib/backup/auto-backup-tick.ts`, `tests/unit/schedule-matcher.test.ts`, `src/proxy.ts` (cron paths must bypass the session redirect; check how proxy matches `/api/*` first)
- Delete: `src/workers/scheduler.ts`, the `node-cron` and `@types/node-cron` deps, the `worker:scheduler` script

**Interfaces:**
- Produces:
  - `isAuthorizedCronRequest(req: Request): boolean`, which uses a constant-time compare of `Bearer ${CRON_SECRET}`. It returns `false` when `CRON_SECRET` is unset.
  - `GET /api/cron/backup` → `{ swept: number; triggered: boolean; jobId?: string }`. It runs `sweepStaleBackupJobs` first, then `runAutoBackupTick`.
  - `GET /api/cron/cleanup-orphans` → `{ deletedCount: number }`.
  - Both export `export const maxDuration = 300` (only if the Next 16 docs in `node_modules/next/dist/docs/` confirm route segment config is valid under `cacheComponents`; otherwise set it in `vercel.json` `functions`).
- **Matcher semantics change to "due since".** `shouldTriggerAutoBackup` returns true when all of these hold:
  - enabled;
  - today (local) is a matching day (DAILY any, WEEKLY Sunday, MONTHLY day 1);
  - local time ≥ `backupTime`;
  - `lastSuccessOrRunningAt` is null or falls on an earlier local day.
- `vercel.json`:

```json
{ "crons": [
  { "path": "/api/cron/backup", "schedule": "0 19 * * *" },
  { "path": "/api/cron/cleanup-orphans", "schedule": "0 20 * * *" }
] }
```

- [ ] **Step 1: Update `schedule-matcher.test.ts`.**
  - The exact-minute case stays true.
  - `now = 2026-12-17T03:10+07:00` with `backupTime '02:00'` and last run the previous day → true (catch-up).
  - `now = 01:59` WIB → false.
  - A second call on the same local day → false.
  - WEEKLY on Monday → false.
- [ ] **Step 2: Write `cron-routes.test.ts`** (Review Focus #5). Call the route handlers directly with a `Request`:
  - No header → 401 and the tick dep is not called.
  - `Bearer wrong` → 401.
  - Correct secret → 200 with the JSON shape.
  - `CRON_SECRET` unset → 401 even with a header of `Bearer `.
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4:** Implement. Read the Next 16 route-handler docs first.
- [ ] **Step 5:** Run `npx vitest run`, `npx tsc --noEmit` and `npm run lint`. Expected: PASS.
- [ ] **Step 6:** Commit: `feat: run scheduled backup and orphan cleanup as authenticated Vercel Cron routes`.

### Task 6: Large uploads via Vercel Blob, optional PDF compression

**Files:**
- Create: `src/app/api/uploads/blob-token/route.ts`, `src/lib/upload/ingest.ts`, `tests/unit/upload-ingest.test.ts`
- Modify: `src/app/api/uploads/route.ts`, `src/components/upload/UploadModal.tsx`, `src/lib/upload/compress-pdf.ts`, `src/components/settings/GoogleDriveCard.tsx` (or the upload note copy), `package.json` (`@vercel/blob`)

**Interfaces:**
- Produces:
  - `UPLOAD_TRANSPORT` env: `'blob' | 'multipart'`, default `'multipart'`. Vercel sets `blob`, and local dev, integration and e2e keep `multipart`.
  - `POST /api/uploads/blob-token` uses `handleUpload` from `@vercel/blob/client`. `onBeforeGenerateToken` requires an authenticated session with the same roles as `POST /api/uploads` (403/401 otherwise). It allows only `application/pdf` and `image/jpeg`, with `maximumSizeInBytes` = the current `maxUploadSizeMb` setting.
  - `POST /api/uploads`:
    - With `Content-Type: application/json` and body `{ blobUrl: string, originalFilename: string }`, it fetches the blob server-side, deletes the blob in `finally`, and from there runs the same validation, compression, storage and DB insert pipeline as multipart.
    - It accepts only `blobUrl`s whose host ends with `.public.blob.vercel-storage.com` (SSRF guard). Any other host → 400 `URL unggahan tidak valid`.
  - `ingestUpload(input: { buffer: Buffer; originalFilename: string; declaredMime: string; actorUserId: string }): Promise<UploadResponse>` is the shared pipeline, extracted from the current route.
  - `PDF_COMPRESSION=off|ghostscript`. Default: `ghostscript` if `existsSync(GS_BINARY_PATH)`, otherwise `off`. With `off`, the PDF is stored as-is with `isCompressed: false`.

- [ ] **Step 1: Write `upload-ingest.test.ts`.**
  - The `blobUrl` host `evil.example.com` → 400 with the exact message, and fetch is not called.
  - A valid blob host with fake fetch returning PDF bytes → stored via fake storage, and the blob is deleted (fake `del` called once) even when the storage upload throws.
  - Spoofed `.pdf` bytes → 400 `Format tidak didukung, hanya PDF atau JPG`.
  - `PDF_COMPRESSION=off` → `isCompressed === false` and the stored bytes equal the input.
  - `blob-token` without a session → 401; BAGIAN → 403.
- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3:** Implement. In `UploadModal`, when `NEXT_PUBLIC_UPLOAD_TRANSPORT === 'blob'`, use `upload()` from `@vercel/blob/client` (`handleUploadUrl: '/api/uploads/blob-token'`) and then POST JSON to `/api/uploads`. Keep the progress UI. Hide the "Mengompres PDF…" step when the server reports `isCompressed: false`.
- [ ] **Step 4:** Run `npx vitest run`, `npx tsc --noEmit` and `npm run lint`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat: support large uploads through Vercel Blob and make PDF compression optional`.

### Task 7: Remove Postgres/Docker stack, switch integration + E2E to libSQL, deploy docs, final gate

**Files:**
- Delete: `Dockerfile`, `.dockerignore`, `docker-compose.prod.yml`, `docker-compose.yml`, `.env.production.example`, `scripts/build-workers.mjs`, `tests/e2e/bin/`, the `esbuild` and `build:workers` script (if nothing else uses them)
- Modify: `next.config.ts` (drop `output: 'standalone'`), `tests/e2e/support/{env,prepare}.ts` (file DB `./.e2e-data/e2e.db`, recreated and migrated + seeded in globalSetup), `playwright.config.ts`, `vitest.integration.config.ts` docs, `docs/UAT-CHECKLIST.md` (environment section → Vercel; AC notes for compression/backup format), `README.md` (dev setup without Docker)
- Create: `docs/DEPLOY-VERCEL.md`

`docs/DEPLOY-VERCEL.md` must include:
- **Turso:** `turso db create earsip`, `turso db show --url`, `turso db tokens create`.
- **Migrations:** `DATABASE_URL=… DATABASE_AUTH_TOKEN=… npm run db:migrate` from a dev machine, then `npm run db:bootstrap` with `BOOTSTRAP_ADMIN_*`.
- **Vercel project:** link the project, add a Blob store, and set the env table for Production: `DATABASE_URL`, `DATABASE_AUTH_TOKEN`, `ENCRYPTION_KEY`, `STORAGE_DRIVER=gdrive`, `UPLOAD_TRANSPORT=blob`, `NEXT_PUBLIC_UPLOAD_TRANSPORT=blob`, `PDF_COMPRESSION=off`, `BLOB_READ_WRITE_TOKEN` (auto), `CRON_SECRET`, `GOOGLE_CLIENT_ID`/`SECRET`, `GOOGLE_REDIRECT_URI=https://<domain>/api/integrations/gdrive/callback`, `APP_URL`, `APP_TIMEZONE=Asia/Jakarta`.
- **Google OAuth:** set the redirect URI.
- **Hobby vs Pro cron note:** see Decision 4.
- **Post-deploy smoke list:** login, connect Drive, upload a 10 MB PDF, `Backup sekarang`, and `curl -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/backup`.

- [ ] **Step 1:** Port E2E and integration infra to a local `file:` DB. TC-008 now asserts that the Manual backup row shows `Berhasil` with no Docker.
- [ ] **Step 2:** Remove the Postgres/Docker artifacts, then confirm with grep: `grep -rnE "pg_dump|pg_restore|postgres|docker compose|node-cron|drizzle-orm/pg|pg-core" src tests scripts package.json` returns nothing.
- [ ] **Step 3:** Write the deploy doc and update UAT/README.
- [ ] **Step 4: Final gate.** Run each of these, with no Docker running:
  - `npx vitest run`
  - `npx tsc --noEmit`
  - `npm run lint`
  - `npm run build`
  - `npm run test:integration` (against `next start` on a migrated + seeded `file:` DB)
  - `npm run test:e2e`, twice

  Expected: all PASS.
- [ ] **Step 5:** Commit: `chore: drop Postgres/Docker stack, run tests on libSQL, add Vercel deploy guide`.

### After the plan: actual deployment (with the user, not a subagent task)

Creating accounts, logging in (`vercel login`, `turso auth login`), creating the Turso DB and Blob store, and setting production secrets are the user's steps. Once they are done, the controller can run `vercel deploy --prod` (it publishes the app, so it needs an explicit go-ahead at that moment) and then the smoke list from `docs/DEPLOY-VERCEL.md`.
