# Phase 3: Disposition, Notifications, Settings (Admin) & Backup/Restore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans` to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete operational workflow of e-Arsip: multi-recipient `Disposisi` creation & status/note tracking (`FR-014`, `FR-015`), in-app `Notifikasi` popover & live Sidebar badge (`FR-002`, `FR-001`), Dashboard right-hand action panel (`FR-004`), Admin `Pengaturan` (upload size limit `FR-016`, AI prompt stub `FR-017`, Google Drive OAuth UI `FR-018`, Users & Bagian CRUD `OQ-01`), and Backup/Restore engine with mandatory pre-restore snapshot & rollback (`FR-019`).

**Architecture:** Dispositions create one parent `dispositions` record and `N` child `disposition_recipients` rows (supporting `"Semua Bagian"` expansion), atomically emitting `notifications` to active users in target departments. Concurrent status updates use an integer `version` optimistic lock. Backups stream a `pg_dump --format=custom` archive to the active `StorageProvider`; restores first create a `PRE_RESTORE` backup snapshot and restore into Postgres with automatic rollback on failure.

**Tech Stack:** Next.js 16.5.2, React 19.3.1, Drizzle ORM + PostgreSQL 16, `zod`, `bcryptjs`, `pg_dump`/`pg_restore` via `child_process.execFile`, `lucide-react`, `vitest`.

**Spec:** [PRD.md](../../../PRD.md) (`FR-001` badge, `FR-002` bell, `FR-004`, `FR-014`–`FR-019`, `OQ-01`, `OQ-02`, `OQ-04`, `OQ-05`, `OQ-08`, `TC-006`, `TC-009`) and [Master Roadmap](./2026-12-17-e-arsip-roadmap.md).

## Global Constraints

- Depends on Phase 1 (`StorageProvider`, `crypto`, `auth/rbac`, `audit`) and Phase 2 (`LetterDetailDrawer`, `DashboardClient`).
- `Disposisi` can ONLY be created for non-deleted `Surat Masuk` (`letterType === 'MASUK'`).
- Disposition instruction is mandatory, max `200` characters (`XX/200` live counter); quick chips: `Tindak lanjuti`, `Pelajari`, `Hadiri`, `Koordinasikan`, `Arsipkan`.
- `BAGIAN` users may ONLY view and update `disposition_recipients` targeting their own `departmentId`.
- `Pengaturan` page & all `/api/settings/*`, `/api/admin/*`, `/api/backups/*` routes are strictly `ADMIN`-only (`403 Forbidden` for all other roles).
- Dashboard `Agenda & rapat hari ini` widget remains hidden during MVP (`OQ-04`).
- `Restore` MUST require explicit confirmation dialog AND create a `PRE_RESTORE` snapshot before running `pg_restore` (`FR-019`, PRD Section 12).

## Review Focus

1. **Concurrent status update by two users on the same disposition recipient (PRD Section 12)**: `PATCH /api/dispositions/[recipientId]` MUST verify `expectedVersion === row.version` in SQL `WHERE` clause and return HTTP `409 Conflict` (`"Status disposisi telah diperbarui pengguna lain, silakan muat ulang"`) on mismatch.
2. **Disposition attempted on a `Surat Keluar` or soft-deleted letter**: `POST /api/dispositions` MUST reject with HTTP `400` (`"Disposisi hanya dapat dibuat untuk Surat Masuk aktif"`).
3. **Past `dueDate` on disposition creation (`FR-014`)**: `createDispositionSchema` MUST reject `dueDate` earlier than today (local date `YYYY-MM-DD`).
4. **Admin deactivating or demoting the last active `ADMIN` account (`OQ-01`)**: `PATCH /api/admin/users/[id]` MUST prevent leaving 0 active `ADMIN` accounts (`400 Bad Request`).
5. **Failure mid-way through `Restore` (`FR-019`, PRD Section 12)**: `restoreFromBackup()` MUST catch restore errors, automatically re-apply the `PRE_RESTORE` snapshot, mark the operation failed in `audit_logs`, and return HTTP `500` with rollback confirmation so DB never stays corrupted.

---

## File Structure Map

| File | Responsibility |
| --- | --- |
| `src/lib/dispositions/service.ts` | Create disposition (with `"Semua Bagian"` expansion), paginated/load-more list, RBAC-scoped update with optimistic `version` lock, follow-up notes, unread counter |
| `src/lib/notifications/service.ts` | Create notifications on disposition/backup events, list unread/recent, mark read / read-all |
| `src/app/api/dispositions/route.ts`, `src/app/api/dispositions/[recipientId]/route.ts` | Disposisi REST endpoints |
| `src/app/api/notifications/route.ts`, `[id]/read/route.ts`, `read-all/route.ts` | In-app notification endpoints |
| `src/components/dispositions/DispositionModal.tsx`, `DispositionFollowUpDrawer.tsx`, `DisposisiClient.tsx` | 520px send modal, follow-up status+note drawer, `/disposisi` tracking page |
| `src/components/shell/NotificationBell.tsx` | Header bell popover + unread dot |
| `src/components/dashboard/TodayActionPanel.tsx` | Dashboard right panel (`Disposisi belum ditindaklanjuti` + `Status backup terakhir`) |
| `src/lib/settings/service.ts`, `src/lib/admin/users-departments.ts` | Settings persistence, AI prompt reset, Users & Bagian CRUD |
| `src/lib/backup/engine.ts` | `runBackupJob`, `retryBackupJob`, `restoreFromBackup` using `execFile('pg_dump' | 'pg_restore')` + `StorageProvider` |
| `src/app/api/settings/route.ts`, `ai-test/route.ts` | Settings GET/PATCH + AI test stub |
| `src/app/api/admin/departments/*`, `src/app/api/admin/users/*` | Admin master data endpoints |
| `src/app/api/backups/route.ts`, `run/route.ts`, `[id]/retry/route.ts`, `[id]/restore/route.ts` | Backup history, trigger, retry, and restore endpoints |
| `src/components/settings/*`, `src/app/(app)/pengaturan/page.tsx` | Upload limit card, AI prompt card, Drive card, Backup/Restore card, Users & Bagian tab |

---

### Task 1: Dispositions & Notifications Services + APIs (`FR-014`, `FR-015`, `TC-006`)

**Files:**
- Create: `src/lib/notifications/service.ts`
- Create: `src/lib/dispositions/validation.ts`
- Create: `src/lib/dispositions/service.ts`
- Create: `src/app/api/dispositions/route.ts`
- Create: `src/app/api/dispositions/[recipientId]/route.ts`
- Create: `src/app/api/notifications/route.ts`
- Create: `src/app/api/notifications/[id]/read/route.ts`
- Create: `src/app/api/notifications/read-all/route.ts`
- Test: `tests/unit/dispositions-validation.test.ts`

**Interfaces:**
- Produces:
  - `createDispositionSchema`: `{ letterId: uuid, recipientDepartmentIds: uuid[] | ['ALL'], instruction: string (1..200), dueDate?: 'YYYY-MM-DD' | null }`
  - `updateDispositionStatusSchema`: `{ status: 'BELUM_DIBACA' | 'DIPROSES' | 'SELESAI', followUpNote?: string | null, expectedVersion: number }`
  - `getUnreadDispositionCount(user: SessionUser): Promise<number>` (used by Sidebar badge).
  - `listRecentActionableDispositions(user: SessionUser, limit: number)` (used by Dashboard panel).

- [ ] **Step 1: Write failing unit tests for instruction limit, past dueDate rejection, and state transitions**

Create `tests/unit/dispositions-validation.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { validateDispositionInput, isValidStatusTransition } from '@/lib/dispositions/validation';

describe('validateDispositionInput', () => {
  it('enforces 200-char max instruction and non-empty recipients (AC-012.2, AC-012.3)', () => {
    expect(
      validateDispositionInput({
        letterId: '00000000-0000-4000-8000-000000000001',
        recipientDepartmentIds: [],
        instruction: 'Tindak lanjuti',
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);

    expect(
      validateDispositionInput({
        letterId: '00000000-0000-4000-8000-000000000001',
        recipientDepartmentIds: ['00000000-0000-4000-8000-000000000002'],
        instruction: 'a'.repeat(201),
        todayIso: '2026-12-17',
      }).ok
    ).toBe(false);
  });

  it('rejects dueDate earlier than today (Review Focus #3)', () => {
    const res = validateDispositionInput({
      letterId: '00000000-0000-4000-8000-000000000001',
      recipientDepartmentIds: ['00000000-0000-4000-8000-000000000002'],
      instruction: 'Segera koordinasikan',
      dueDate: '2026-12-16',
      todayIso: '2026-12-17',
    });
    expect(res.ok).toBe(false);
  });
});

describe('isValidStatusTransition', () => {
  it('allows progression and reopening if needed, rejecting unknown states', () => {
    expect(isValidStatusTransition('BELUM_DIBACA', 'DIPROSES')).toBe(true);
    expect(isValidStatusTransition('DIPROSES', 'SELESAI')).toBe(true);
    expect(isValidStatusTransition('BELUM_DIBACA', 'SELESAI')).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/dispositions-validation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement disposition & notification services and Route Handlers**

Key details:
- `POST /api/dispositions`: requires `ADMIN`, `STAF_TU`, or `PIMPINAN`; verifies target letter exists, `deletedAt IS NULL`, and `letterType === 'MASUK'` (Review Focus #2); expands `'ALL'` to all departments; inserts parent `dispositions` + `disposition_recipients` (`status: 'BELUM_DIBACA'`, `version: 1`); inserts `DISPOSITION_NEW` notifications for active users in target departments; logs `DISPOSITION_SENT`.
- `GET /api/dispositions`: supports `status` (`ALL` | `BELUM_DIBACA` | `DIPROSES` | `SELESAI`), `q` (matches `letterNumber` or department name), `offset`, `limit` (default `7` for load-more `FR-015`), returning `items`, `total`, `hasMore`, and tab `counts`. Automatically scopes to `user.departmentId` when `user.role === 'BAGIAN'`.
- `PATCH /api/dispositions/[recipientId]`: enforces `BAGIAN` ownership check; executes `UPDATE disposition_recipients SET status = ..., follow_up_note = ..., version = version + 1, read_at = COALESCE(read_at, NOW()), completed_at = ... WHERE id = $1 AND version = $expectedVersion`; if `rowCount === 0`, returns HTTP `409` (Review Focus #1); notifies sender (`DISPOSITION_UPDATED`) and logs `DISPOSITION_UPDATED`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```bash
npx vitest run tests/unit/dispositions-validation.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/dispositions src/lib/notifications src/app/api/dispositions src/app/api/notifications tests/unit/dispositions-validation.test.ts
git commit -m "feat: add disposition multi-recipient workflow, optimistic locking, and notification APIs"
```

---

### Task 2: Disposisi UI, Follow-Up Drawer, Notification Bell & Dashboard Action Panel (`FR-004`, `FR-014`, `FR-015`)

**Files:**
- Create: `src/components/dispositions/DispositionModal.tsx`
- Create: `src/components/dispositions/DispositionFollowUpDrawer.tsx`
- Create: `src/components/dispositions/DisposisiClient.tsx`
- Create: `src/app/(app)/disposisi/page.tsx`
- Create: `src/components/shell/NotificationBell.tsx`
- Create: `src/components/dashboard/TodayActionPanel.tsx`
- Modify: `src/components/shell/Header.tsx` (mount `NotificationBell`)
- Modify: `src/components/shell/Sidebar.tsx` & `src/app/(app)/layout.tsx` (pass live `unreadDispositionCount`)
- Modify: `src/components/archive/LetterDetailDrawer.tsx` (wire `Disposisi` CTA to `DispositionModal`)
- Modify: `src/components/dashboard/DashboardClient.tsx` & `src/app/api/dashboard/route.ts` (mount `TodayActionPanel`)

**Interfaces:**
- Consumes: `/api/dispositions/*`, `/api/notifications/*`, `/api/backups`, `LetterDetailDrawer` (Phase 2).

- [ ] **Step 1: Build `DispositionModal.tsx` (520px)**

Pin exact PRD `FR-014` details:
- Header displays letter number & title context.
- `Penerima / Bagian` multi-select with removable chips (`×`), autocomplete dropdown displaying `"<nama_bagian> — <nama_pejabat_pic>"` plus `"Semua Bagian"` option.
- `Instruksi Singkat` with 5 quick chips (`Tindak lanjuti`, `Pelajari`, `Hadiri`, `Koordinasikan`, `Arsipkan`), live `XX/200` counter, `maxLength={200}`.
- Optional `Batas Waktu` date picker (`min={todayIso}`).
- Submit `Kirim Disposisi` calls `POST /api/dispositions`, triggers router refresh so Sidebar badge & letter status update immediately.

- [ ] **Step 2: Build `DispositionFollowUpDrawer.tsx` & `DisposisiClient.tsx` (`/disposisi`)**

Pin exact PRD `FR-015` details:
- Info banner: `"Buat disposisi dari detail surat masuk"`.
- Status tabs with counts: `Semua`, `Belum dibaca` (red), `Diproses` (amber), `Selesai` (green).
- Search input by `Nomor Surat` or `Penerima / Bagian`.
- Table columns: `Surat Masuk` (Nomor Surat + date + Judul), `Penerima / Bagian`, `Instruksi`, `Batas Waktu`, `Status` badge, `Buka` (`chevron-right`).
- Rows with `status === 'BELUM_DIBACA'` use background `bg-[#fffcfc]`.
- Footer: `"Menampilkan X dari Y disposisi"` + `Muat lebih banyak` button.
- Clicking `Buka` opens `DispositionFollowUpDrawer` showing letter preview link/download, sender, instruction, status selector (`Belum dibaca` / `Diproses` / `Selesai`), `Catatan Tindak Lanjut` textarea (`OQ-02`), and `Simpan Tindak Lanjut` sending `expectedVersion`.

- [ ] **Step 3: Build `NotificationBell.tsx` & `TodayActionPanel.tsx` (`FR-004`)**

Include:
- `NotificationBell`: red unread dot when `unreadCount > 0`; click toggles popover listing recent notifications, clicking an item marks read and navigates to `/disposisi` or `/pengaturan`, plus `Tandai semua dibaca`.
- `TodayActionPanel`: renders `Yang Harus Dilakukan Hari Ini` with:
  1. `Disposisi belum ditindaklanjuti` (count badge, top 2 actionable cards with Nomor Surat, status badge, Judul, Pengirim + relative time, and `"Lihat [N] disposisi lainnya ->"` link to `/disposisi`, or positive empty state).
  2. `Status backup terakhir` (green/red status icon, timestamp, file count, total size, and `Detail` link to `/pengaturan`).
  3. **Agenda widget intentionally omitted in MVP** (`OQ-04`).

- [ ] **Step 4: Run lint & production build**

Run:
```bash
npm run lint
npm run build
```
Expected: 0 lint errors, clean Next.js 16 build.

- [ ] **Step 5: Commit**

```bash
git add src/components/dispositions src/app/\(app\)/disposisi src/components/shell src/components/dashboard src/components/archive/LetterDetailDrawer.tsx src/app/\(app\)/layout.tsx src/app/api/dashboard
git commit -m "feat: implement Disposisi UI, Notification Bell popover, and Dashboard action panel"
```

---

### Task 3: Settings Backend, AI Prompt Stub & Admin Users/Bagian CRUD (`FR-016`, `FR-017`, `OQ-01`)

**Files:**
- Create: `src/lib/settings/validation.ts`
- Create: `src/lib/settings/service.ts`
- Create: `src/lib/admin/guards.ts`
- Create: `src/lib/admin/users-departments.ts`
- Create: `src/app/api/settings/route.ts`
- Create: `src/app/api/settings/ai-test/route.ts`
- Create: `src/app/api/admin/departments/route.ts`
- Create: `src/app/api/admin/departments/[id]/route.ts`
- Create: `src/app/api/admin/users/route.ts`
- Create: `src/app/api/admin/users/[id]/route.ts`
- Test: `tests/unit/settings-and-admin.test.ts`

**Interfaces:**
- Produces:
  - `updateSettingsSchema`: `{ maxUploadSizeMb (1..100), aiDatePrompt (1..1000), autoBackupEnabled, backupFrequency ('DAILY' | 'WEEKLY' | 'MONTHLY'), backupTime ('HH:MM') }`
  - `GET /api/settings` & `PATCH /api/settings` (`ADMIN` only; never returns encrypted Drive tokens).
  - `POST /api/settings/ai-test` (`ADMIN` only; returns HTTP `501` `{ status: 'COMING_SOON', message: 'Fitur AI Pembaca Tanggal Surat segera aktif pada versi V1' }`).
  - `/api/admin/departments/*` (`GET` allowed for any authenticated user to populate disposition recipient dropdown; `POST`/`PATCH`/`DELETE` `ADMIN` only).
  - `/api/admin/users/*` (`ADMIN` only).

- [ ] **Step 1: Write failing unit tests for settings constraints & last-admin guard**

Create `tests/unit/settings-and-admin.test.ts`:
```ts
import { describe, it, expect } from 'vitest';
import { updateSettingsSchema } from '@/lib/settings/validation';
import { assertNotRemovingLastAdmin } from '@/lib/admin/guards';

describe('updateSettingsSchema', () => {
  it('enforces maxUploadSizeMb 1..100 and aiDatePrompt <= 1000 chars', () => {
    expect(updateSettingsSchema.safeParse({ maxUploadSizeMb: 0 }).success).toBe(false);
    expect(updateSettingsSchema.safeParse({ maxUploadSizeMb: 15, aiDatePrompt: 'a'.repeat(1001) }).success).toBe(false);
    expect(
      updateSettingsSchema.safeParse({
        maxUploadSizeMb: 15,
        aiDatePrompt: 'Baca tanggal surat',
        autoBackupEnabled: true,
        backupFrequency: 'DAILY',
        backupTime: '02:00',
      }).success
    ).toBe(true);
  });
});

describe('assertNotRemovingLastAdmin', () => {
  it('throws when demoting or deactivating the sole active admin (Review Focus #4)', () => {
    expect(() =>
      assertNotRemovingLastAdmin({ targetWasActiveAdmin: true, remainingActiveAdmins: 1, nextRole: 'STAF_TU', nextIsActive: true })
    ).toThrow('Minimal harus ada satu Administrator aktif');
    expect(() =>
      assertNotRemovingLastAdmin({ targetWasActiveAdmin: true, remainingActiveAdmins: 2, nextRole: 'STAF_TU', nextIsActive: true })
    ).not.toThrow();
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/settings-and-admin.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement settings & admin services and Route Handlers**

Key details:
- `PATCH /api/settings`: updates `system_settings`, logs `SETTINGS_UPDATED` to `audit_logs`.
- `POST /api/admin/users`: validates email uniqueness, hashes password (`bcryptjs`, cost 10), requires `departmentId` when `role === 'BAGIAN'`.
- `PATCH /api/admin/users/[id]`: runs `assertNotRemovingLastAdmin`, allows optional password reset, role/jobTitle/department update, and active toggle.
- `DELETE /api/admin/departments/[id]`: blocks deletion if referenced by active users or dispositions (`409 Conflict`).

- [ ] **Step 4: Run tests and typecheck**

Run:
```bash
npx vitest run tests/unit/settings-and-admin.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/settings src/lib/admin src/app/api/settings src/app/api/admin tests/unit/settings-and-admin.test.ts
git commit -m "feat: add Settings, AI prompt stub, and Admin Users/Departments APIs"
```

---

### Task 4: Backup & Restore Engine (`FR-019`, `TC-009`)

**Files:**
- Create: `src/lib/backup/restore-flow.ts`
- Create: `src/lib/backup/engine.ts`
- Create: `src/app/api/backups/route.ts`
- Create: `src/app/api/backups/run/route.ts`
- Create: `src/app/api/backups/[id]/retry/route.ts`
- Create: `src/app/api/backups/[id]/restore/route.ts`
- Test: `tests/unit/backup-restore-engine.test.ts`

**Interfaces:**
- Consumes: `db`, `backupJobs`, `getStorageProvider()`, `recordAuditLog`, `notifyAdminsBackupFailed`.
- Produces:
  - `runBackupJob(input: { triggerType: 'OTOMATIS' | 'MANUAL' | 'PRE_RESTORE'; actorUserId?: string | null; deps?: BackupDeps }): Promise<BackupJobRecord>`
  - `restoreFromBackup(input: { backupJobId: string; actorUserId: string; deps?: BackupDeps }): Promise<{ restoredFromId: string; preRestoreBackupId: string }>`
  - `BackupDeps` injectable interface (`dumpDb(outPath)`, `restoreDb(inPath)`, `storage`) so unit tests verify pre-restore snapshot and automatic rollback without needing a destructive live DB restore!

- [ ] **Step 1: Write failing unit tests for backup success, failure notification, and restore rollback (Review Focus #5)**

Create `tests/unit/backup-restore-engine.test.ts`:
```ts
import { describe, it, expect, vi } from 'vitest';
import { executeRestoreSequence } from '@/lib/backup/restore-flow';

describe('executeRestoreSequence', () => {
  it('creates a PRE_RESTORE snapshot before restoring target dump', async () => {
    const order: string[] = [];
    const result = await executeRestoreSequence({
      createPreRestoreSnapshot: async () => {
        order.push('pre-restore');
        return { id: 'pre-1', buffer: Buffer.from('pre-dump') };
      },
      downloadTargetBackup: async () => {
        order.push('download-target');
        return Buffer.from('target-dump');
      },
      applyDump: async () => {
        order.push('apply-target');
      },
    });
    expect(order).toEqual(['pre-restore', 'download-target', 'apply-target']);
    expect(result.preRestoreBackupId).toBe('pre-1');
  });

  it('automatically rolls back to PRE_RESTORE snapshot when target restore fails (Review Focus #5)', async () => {
    const applyDump = vi
      .fn()
      .mockRejectedValueOnce(new Error('pg_restore exited 1'))
      .mockResolvedValueOnce(undefined);

    await expect(
      executeRestoreSequence({
        createPreRestoreSnapshot: async () => ({ id: 'pre-1', buffer: Buffer.from('safe-snapshot') }),
        downloadTargetBackup: async () => Buffer.from('corrupt-target'),
        applyDump,
      })
    ).rejects.toThrow('Restore gagal dan database telah dikembalikan ke snapshot pra-restore');

    expect(applyDump).toHaveBeenCalledTimes(2);
    expect(applyDump.mock.calls[1][0].equals(Buffer.from('safe-snapshot'))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify failure**

Run: `npx vitest run tests/unit/backup-restore-engine.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `src/lib/backup/restore-flow.ts`, `src/lib/backup/engine.ts`, and `/api/backups/*`**

Key details:
- `dumpDb(outPath)` invokes `execFile('pg_dump', ['--format=custom', '--no-owner', '--no-acl', '-f', outPath, process.env.DATABASE_URL!])`.
- `restoreDb(inPath)` invokes `execFile('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-acl', '-d', process.env.DATABASE_URL!, inPath])`.
- On `runBackupJob` error (e.g., `StorageDisconnectedError` -> `"Gagal, koneksi Drive terputus"`), updates `backup_jobs.status = 'GAGAL'`, sets `errorMessage`, and emits `BACKUP_FAILED` notification to all active `ADMIN` users.
- `POST /api/backups/[id]/restore`: requires `ADMIN` + `{ confirm: true }` payload; calls `restoreFromBackup`, logs `BACKUP_RESTORED` or `BACKUP_RESTORE_ROLLED_BACK`.

- [ ] **Step 4: Run tests and typecheck**

Run:
```bash
npx vitest run tests/unit/backup-restore-engine.test.ts
npx tsc --noEmit
```
Expected: PASS, zero TS errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/backup src/app/api/backups tests/unit/backup-restore-engine.test.ts
git commit -m "feat: implement Backup/Restore engine with pre-restore snapshot and automatic rollback"
```

---

### Task 5: `Pengaturan` Page UI (4 Core Cards + Users & Bagian Tab) (`FR-016`–`FR-019`, `OQ-01`)

**Files:**
- Create: `src/components/settings/UploadLimitCard.tsx`
- Create: `src/components/settings/AiDatePromptCard.tsx`
- Create: `src/components/settings/GoogleDriveCard.tsx`
- Create: `src/components/settings/BackupRestoreCard.tsx`
- Create: `src/components/settings/UsersAndDepartmentsPanel.tsx`
- Create: `src/components/settings/PengaturanClient.tsx`
- Create: `src/app/(app)/pengaturan/page.tsx`

**Interfaces:**
- Consumes: `/api/settings`, `/api/storage/quota`, `/api/integrations/gdrive/*`, `/api/backups/*`, `/api/admin/users/*`, `/api/admin/departments/*`.

- [ ] **Step 1: Build the 4 PRD Settings Cards & Header `Simpan Perubahan`**

Pin exact PRD UI elements:
- `UploadLimitCard`: stepper `-` / numeric input / `MB` unit / `+` (`1..100`, default `25 MB`).
- `AiDatePromptCard`: badge `Segera aktif`, editable `Prompt AI` textarea (`maxLength={1000}` + `XXX/1000` counter), `Kembalikan default` restoring `DEFAULT_AI_DATE_PROMPT` (`AC-015.1`), `Uji dengan contoh surat` button showing coming-soon notice.
- `GoogleDriveCard`: green `Terhubung` / red `Terputus` status badge, email, `/e-Arsip` folder path, last synced time, quota bar (`X,X GB dari Y GB (Z%)`), `Putuskan` button with destructive confirmation modal (noting files on Drive are NOT deleted), or `Hubungkan Google Drive` link to `/api/integrations/gdrive/connect`.
- `BackupRestoreCard`: `Status terakhir` banner, `Jadwal backup otomatis` toggle (`On`/`Off`), `Frekuensi` select (`Setiap hari`, `Setiap minggu`, `Setiap bulan`), `Jam` picker (`02:00`), `Backup sekarang` button with spinner, `Riwayat backup` list (`Otomatis`/`Manual`, size, `circle-check` green / `circle-x` red, error message, `Restore` / `Coba lagi` per row), plus high-friction `Restore` confirmation dialog (`AC-016.3`).

- [ ] **Step 2: Build `UsersAndDepartmentsPanel.tsx` & wire `/pengaturan` page (Admin-guarded)**

Include:
- Tabs in `Pengaturan`: `Konfigurasi Sistem` (4 cards above) and `Pengguna & Bagian` (`OQ-01`).
- `UsersAndDepartmentsPanel`: CRUD table for `Bagian` (`nama_bagian`, `nama_pejabat_pic`) and `Pengguna` (`nama_lengkap`, `email`, `jabatan`, `role`, `bagian`, `status aktif`, create/edit modal + password reset).
- `src/app/(app)/pengaturan/page.tsx`: server-side checks `user.role === 'ADMIN'`, redirecting non-admins to `/` (wrapped in `<Suspense>`).

- [ ] **Step 3: Run tests, lint, and production build**

Run:
```bash
npx vitest run
npm run lint
npm run build
```
Expected: All tests PASS, 0 lint errors, clean Next.js 16 build.

- [ ] **Step 4: Commit**

```bash
git add src/components/settings src/app/\(app\)/pengaturan
git commit -m "feat: implement Pengaturan page with Upload, AI Stub, Google Drive, Backup/Restore, and Users/Bagian"
```
