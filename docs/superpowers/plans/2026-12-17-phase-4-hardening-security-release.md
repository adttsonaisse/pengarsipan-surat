# Phase 4: Hardening, Security/RBAC Audit, Playwright E2E & Production Release Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden e-Arsip for production deployment: add the recurring backup & orphan-file cleanup worker, verify security/RBAC compliance (`TC-010`), automate full browser E2E journeys (`TC-005`–`TC-008`), polish UI/a11y/empty states against `arsipsurat.fig`, and package a repeatable Docker production deployment with Ghostscript and PostgreSQL backup tools.

**Architecture:** A standalone TypeScript scheduler worker (`src/workers/scheduler.ts`) runs alongside the Next.js container in Docker Compose, polling `system_settings` every minute to trigger `runBackupJob('OTOMATIS')` at the configured WIB/local `backupTime` & `backupFrequency` and purging unattached `PENDING` files older than 24 hours. Playwright runs end-to-end against a seeded staging stack (`STORAGE_DRIVER=local`).

**Tech Stack:** Next.js 16.5.2, PostgreSQL 16, `node-cron`, `@playwright/test`, `vitest`, Docker multi-stage build (`node:22-alpine` + `ghostscript` + `postgresql16-client`).

**Spec:** [PRD.md](../../../PRD.md) (`NFR-001`–`NFR-007`, `TC-005`, `TC-006`, `TC-007`, `TC-009`, `TC-010`, Section 10.6 & 14) and [Master Roadmap](./2026-12-17-e-arsip-roadmap.md).

## Global Constraints

- Depends on Phases 1, 2, and 3 being complete and passing unit tests + `npm run build`.
- Production container MUST include `gs` (Ghostscript) and `pg_dump` / `pg_restore` (`postgresql16-client`) matching Postgres 16.
- Security headers (`X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`) configured in `next.config.ts`.
- All Playwright E2E tests MUST run deterministically against a clean seeded database without relying on external Google Drive credentials (`STORAGE_DRIVER=local`).

## Review Focus

1. **Unauthenticated direct access to file preview/download (`/api/files/[id]/preview` or `/download`)**: MUST return HTTP `401`, never streaming archive PDFs/JPGs to unauthenticated callers (`NFR-003`).
2. **Privilege escalation by `STAF_TU`, `PIMPINAN`, or `BAGIAN` calling `/api/settings`, `/api/admin/*`, or `/api/backups/*`**: MUST return HTTP `403` across every HTTP verb (`TC-010`).
3. **`BAGIAN` user attempting to update another department's disposition (`PATCH /api/dispositions/[otherRecipientId]`)**: MUST return HTTP `403` (`TC-010`).
4. **Duplicate automatic backup trigger within the same minute/day**: Scheduler's `shouldTriggerAutoBackup()` MUST deduplicate against `lastRunAt` so a container restart or tick jitter never fires two backups for the same schedule window.
5. **Orphaned `PENDING` uploaded files left behind when a user closes `Modal Upload` without saving metadata**: Daily cleanup job MUST delete `PENDING` `file_assets` older than 24 hours from both storage and DB, never touching `ATTACHED` files.

---

## File Structure Map

| File | Responsibility |
| --- | --- |
| `src/lib/backup/schedule-matcher.ts` | Pure schedule matching (`DAILY`, `WEEKLY`, `MONTHLY`) + deduplication guard |
| `src/lib/upload/cleanup-orphans.ts` | Deletes `PENDING` `file_assets` older than `maxAgeHours` (default 24h) |
| `src/workers/scheduler.ts` | Long-running `node-cron` worker executing scheduled backups and daily orphan cleanup |
| `tests/integration/security-rbac.test.ts` | `TC-010` API security & RBAC test suite |
| `playwright.config.ts`, `tests/e2e/archiving-and-disposition.spec.ts` | `TC-005`, `TC-006`, `TC-007`, `TC-008`, `AC-014.1` browser E2E suite |
| `next.config.ts` | Security headers & `output: 'standalone'` for Docker |
| `Dockerfile`, `docker-compose.prod.yml` | Production multi-stage image (Next.js + Ghostscript + `postgresql16-client`) + Compose stack (web, scheduler, postgres) |
| `docs/UAT-CHECKLIST.md` | Stakeholder sign-off checklist mapped to `AC-001.1`–`AC-016.3` |

---

### Task 1: Scheduled Backup Worker & Orphan File Cleanup (`FR-019`, Section 10.6)

**Files:**
- Modify: `package.json` (install `node-cron` + `@types/node-cron`; add `"worker:scheduler": "tsx src/workers/scheduler.ts"`)
- Create: `src/lib/backup/schedule-matcher.ts`
- Create: `src/lib/upload/cleanup-orphans.ts`
- Create: `src/workers/scheduler.ts`
- Test: `tests/unit/schedule-matcher.test.ts`

**Interfaces:**
- Consumes: `runBackupJob` (Phase 3), `getStorageProvider` (Phase 1), `db`, `systemSettings`, `fileAssets`.
- Produces:
  - `shouldTriggerAutoBackup(input: { enabled: boolean; frequency: 'DAILY' | 'WEEKLY' | 'MONTHLY'; backupTime: string; now: Date; lastSuccessOrRunningAt: Date | null }): boolean`
  - `cleanupOrphanedUploads(maxAgeHours?: number): Promise<{ deletedCount: number }>`

- [ ] **Step 1: Write failing unit tests for schedule matching & deduplication (Review Focus #4)**

Create `tests/unit/schedule-matcher.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { shouldTriggerAutoBackup } from '@/lib/backup/schedule-matcher';

describe('shouldTriggerAutoBackup', () => {
  it('triggers DAILY at configured HH:MM when not already run today', () => {
    expect(
      shouldTriggerAutoBackup({
        enabled: true,
        frequency: 'DAILY',
        backupTime: '02:00',
        now: new Date('2026-12-17T02:00:15+07:00'),
        lastSuccessOrRunningAt: new Date('2026-12-16T02:00:05+07:00'),
      })
    ).toBe(true);
  });

  it('does not double-trigger within the same day (Review Focus #4)', () => {
    expect(
      shouldTriggerAutoBackup({
        enabled: true,
        frequency: 'DAILY',
        backupTime: '02:00',
        now: new Date('2026-12-17T02:00:45+07:00'),
        lastSuccessOrRunningAt: new Date('2026-12-17T02:00:02+07:00'),
      })
    ).toBe(false);
  });

  it('never triggers when autoBackupEnabled is false', () => {
    expect(
      shouldTriggerAutoBackup({
        enabled: false,
        frequency: 'DAILY',
        backupTime: '02:00',
        now: new Date('2026-12-17T02:00:00+07:00'),
        lastSuccessOrRunningAt: null,
      })
    ).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/schedule-matcher.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `schedule-matcher.ts`, `cleanup-orphans.ts`, and `src/workers/scheduler.ts`**

Key details:
- `schedule-matcher.ts`: evaluates `now` in `process.env.APP_TIMEZONE || 'Asia/Jakarta'` (`Intl.DateTimeFormat`), matching `DAILY` (every day at `HH:MM`), `WEEKLY` (Sunday at `HH:MM`), and `MONTHLY` (day `1` at `HH:MM`), and checks `lastSuccessOrRunningAt` is not in the same calendar day.
- `cleanup-orphans.ts`: selects `file_assets` where `status = 'PENDING'` and `uploadedAt < now - maxAgeHours`, deletes from `getStorageProvider()` then marks deleted/removes row (Review Focus #5).
- `src/workers/scheduler.ts`: runs minute cron `* * * * *` checking `shouldTriggerAutoBackup` -> calls `runBackupJob({ triggerType: 'OTOMATIS' })`, and daily `0 3 * * *` calling `cleanupOrphanedUploads(24)`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```bash
npm install node-cron && npm install -D @types/node-cron
npx vitest run tests/unit/schedule-matcher.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/lib/backup/schedule-matcher.ts src/lib/upload/cleanup-orphans.ts src/workers/scheduler.ts tests/unit/schedule-matcher.test.ts
git commit -m "feat: add scheduled backup worker and daily orphan upload cleanup"
```

---

### Task 2: Security & RBAC Integration Test Suite (`TC-010`)

**Files:**
- Create: `tests/integration/security-rbac.test.ts`
- Modify: `next.config.ts` (add security headers: `X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `output: 'standalone'`)

**Interfaces:**
- Consumes: running Next.js server (`TEST_BASE_URL`, default `http://localhost:3000`) seeded with the 4 role accounts from Phase 1 (`admin@instansi.go.id`, `rina.tu@instansi.go.id`, `pimpinan@instansi.go.id`, `kepegawaian@instansi.go.id`).

- [ ] **Step 1: Write `tests/integration/security-rbac.test.ts` covering Review Focus #1, #2, #3 & `TC-010`**

Include assertions for:
- Unauthenticated requests to `/api/letters`, `/api/documents`, `/api/dispositions`, `/api/settings`, `/api/files/<id>/preview` return `401`.
- `STAF_TU`, `PIMPINAN`, and `BAGIAN` calling `GET/PATCH /api/settings`, `POST /api/backups/run`, `GET /api/admin/users` all receive `403`.
- `BAGIAN` calling `POST /api/uploads`, `POST /api/letters`, `POST /api/dispositions` receives `403`.
- `BAGIAN` (Kepegawaian) attempting `PATCH /api/dispositions/<recipientId belonging to Keuangan>` receives `403`.
- `ADMIN` reading `GET /api/settings` never receives `gdriveRefreshTokenEnc` or `gdriveAccessTokenEnc` keys in JSON body.
- Uploading a spoofed `.pdf` (non-PDF magic bytes) returns `400` with `"Format tidak didukung, hanya PDF atau JPG"`.

- [ ] **Step 2: Add security headers & `output: 'standalone'` to `next.config.ts` and run suite against dev/staging server**

Run:
```bash
TEST_BASE_URL=http://localhost:3000 npx vitest run tests/integration/security-rbac.test.ts
```
Expected: All security & RBAC assertions PASS.

- [ ] **Step 3: Commit**

```bash
git add next.config.ts tests/integration/security-rbac.test.ts
git commit -m "test: add TC-010 security & RBAC integration suite and Next.js security headers"
```

---

### Task 3: End-to-End Playwright Test Suite (`TC-005`, `TC-006`, `TC-007`, `TC-008`)

**Files:**
- Modify: `package.json` (install `@playwright/test`, add `"test:e2e": "playwright test"`)
- Create: `playwright.config.ts`
- Create: `tests/e2e/fixtures/sample.pdf`, `tests/e2e/fixtures/sample.jpg`
- Create: `tests/e2e/archiving-and-disposition.spec.ts`

- [ ] **Step 1: Install Playwright and configure `playwright.config.ts`**

Run:
```bash
npm install -D @playwright/test
npx playwright install chromium
```
Configure `baseURL: 'http://localhost:3000'`, viewport `1440×900` (matching PRD design frame), and trace on first retry.

- [ ] **Step 2: Implement `tests/e2e/archiving-and-disposition.spec.ts` covering 4 core journeys**

Tests to include:
1. **`TC-005` Upload -> Create Letter -> Inline Category -> Dashboard & Arsip Surat:** Sign in as `rina.tu@instansi.go.id` -> click Header `Upload` -> upload `sample.pdf` -> click `Lanjut isi detail ->` -> add new category `"Memo Pimpinan"` inline without losing form data -> save -> verify letter appears in `Arsip Surat` and `Dashboard` `Surat Terakhir Disimpan` (`Surat Masuk`).
2. **`TC-006` Detail Surat Masuk -> Multi-Recipient Disposisi -> Status & Follow-up Update:** Sign in as `pimpinan@instansi.go.id` -> open `Detail Surat` -> click `Disposisi` -> select `Bagian Kepegawaian` + chip `Tindak lanjuti` -> send -> sign in as `kepegawaian@instansi.go.id` -> see Sidebar badge & Bell notification -> open `/disposisi`, verify `#fffcfc` unread highlight -> open follow-up drawer -> update status to `Selesai` with note -> verify status updates across `Disposisi` and `Arsip Surat`.
3. **`TC-007` Dokumen Lain Creatable Combobox & Filter Chips:** Sign in as `rina.tu@instansi.go.id` -> go to `/dokumen-lain` -> open `Tambah Dokumen Lain` -> type `"Kajian Teknis"` in combobox -> click `"+ Tambah jenis “Kajian Teknis”"` -> upload `sample.jpg` -> save -> click chip `Kajian Teknis (1)` -> verify filtered row & preview.
4. **`TC-008` & `AC-014.1` Excel Export + Dynamic Upload Limit:** Export `.xlsx` from `/arsip-surat` (verify non-empty download); sign in as `admin@instansi.go.id` -> `/pengaturan` -> change `Batas ukuran upload` to `15 MB` -> save -> trigger manual backup (`Backup sekarang`) -> verify `Manual` row appears in `Riwayat backup`.

- [ ] **Step 3: Execute Playwright E2E suite**

Run: `npm run test:e2e`
Expected: All 4 E2E journeys PASS on Chromium `1440×900`.

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json playwright.config.ts tests/e2e
git commit -m "test: add Playwright E2E suite covering TC-005 through TC-008 and settings/backup"
```

---

### Task 4: Visual/A11y Audit, Production Docker Stack & UAT Checklist

**Files:**
- Create: `Dockerfile`
- Create: `docker-compose.prod.yml`
- Create: `docs/UAT-CHECKLIST.md`

- [ ] **Step 1: Perform UI, Keyboard Accessibility & Responsive Desktop Audit (`1280×720` & `1440×900`)**

Verify against `PRD.md` Section 6.3, `NFR-006`, `NFR-007`, and `arsipsurat.fig`:
- `Ctrl+K` / `Cmd+K` focuses global search from every route; `Esc` closes every modal and drawer; visible focus rings on buttons/inputs/tabs.
- All empty states render cleanly (`Dashboard` 0 letters, `Arsip Surat` 0 results, `Dokumen Lain` 0 results, `Pencarian` 0 results, `Disposisi` 0 unread, `Google Drive` disconnected banner).
- No horizontal overflow at `1280×720` or `1440×900`.

- [ ] **Step 2: Create `Dockerfile` and `docker-compose.prod.yml`**

Pin exact container requirements:
- `Dockerfile`: multi-stage `node:22-alpine` build running `npm ci`, `npm run build`, copying `.next/standalone`, `.next/static`, `public`, `drizzle`, and installing `apk add --no-cache ghostscript postgresql16-client tzdata` with `ENV TZ=Asia/Jakarta`.
- `docker-compose.prod.yml`: 3 services:
  - `postgres` (`postgres:16-alpine` with healthcheck & named volume)
  - `web` (built from `Dockerfile`, port `3000`, `STORAGE_DRIVER=gdrive`, depends on `postgres` healthy)
  - `scheduler` (same image, entrypoint `npm run worker:scheduler`, depends on `postgres` healthy)

- [ ] **Step 3: Write `docs/UAT-CHECKLIST.md` & run final full verification gate**

Create `docs/UAT-CHECKLIST.md` mapping every acceptance criterion `AC-001.1` through `AC-016.3` for stakeholder UAT sign-off, then run:
```bash
npx vitest run
npm run lint
npm run build
docker build -t earsip:prod .
```
Expected: All unit tests PASS, 0 lint errors, clean Next.js 16 production build, Docker image builds cleanly with `gs --version` and `pg_dump --version` verified.

- [ ] **Step 4: Commit**

```bash
git add Dockerfile docker-compose.prod.yml docs/UAT-CHECKLIST.md
git commit -m "chore: add production Docker stack with Ghostscript/Postgres client and UAT checklist"
```
