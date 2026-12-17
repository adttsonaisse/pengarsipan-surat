# e-Arsip — Master Execution Roadmap & Architecture

> **For agentic workers:** This is the master roadmap and shared architectural contract for e-Arsip MVP. Execute the phases in order using the phase-specific implementation plans linked below. Follow `superpowers:subagent-driven-development` (recommended) or `superpowers:executing-plans`.

**Goal:** Deliver the complete e-Arsip MVP (Pengarsipan Surat & Dokumen) covering all 6 active modules (`Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi`, `Pengaturan`) with PostgreSQL + Drizzle ORM, Email/Password RBAC auth, Google Drive OAuth 2.0 + local dev storage adapter, server-side Ghostscript PDF compression, audit logging, and scheduled/manual backup & restore.

**Spec:** [PRD.md](../../../PRD.md) (v0.1) + Design Prototype `/home/adttsonaisse/Documents/Design/arsipsurat.fig` (14 frames).

---

## 1. Confirmed Decisions (Resolving `OQ-01`–`OQ-08`)

| Open Question | Confirmed Decision |
| --- | --- |
| `OQ-01` Auth, RBAC & User/Bagian | Email & Password (`bcryptjs` + HTTP-only opaque DB session cookie `earsip_session`), 4 roles (`ADMIN`, `STAF_TU`, `PIMPINAN`, `BAGIAN`), plus User & Bagian management inside `Pengaturan` (Admin only) and initial seed data. |
| `OQ-02` Edit/Hapus & Tindak Lanjut Disposisi | Letters & Other Documents support edit + soft-delete (`deleted_at`) for `ADMIN` & `STAF_TU`, recording every change in `audit_logs`. Opening a Disposisi lets recipients update status (`BELUM_DIBACA` → `DIPROSES` → `SELESAI`) and save a follow-up note (`follow_up_note`). |
| `OQ-03` `Modal Upload -> Lanjut isi detail` | Footer lets user choose destination (`Arsip Surat` vs `Dokumen Lain`) when clicking `Lanjut isi detail ->`. Multi-file batches open the target Drawer with a `"File X dari N"` queue stepper so each uploaded file gets its own metadata record cleanly; canceling preserves unattached files only until orphan cleanup. |
| `OQ-04` Dashboard `Agenda & rapat hari ini` | Hidden during MVP (since `Administrasi` module is locked `Segera hadir`). Dashboard right panel displays `Disposisi belum ditindaklanjuti` and `Status backup terakhir`. |
| `OQ-05` `AI scan` (`FR-017`) | Remains a `"Segera aktif"` stub in MVP (target V1). `Pengaturan` renders the AI prompt card (editable & persisted prompt max 1.000 chars + `Kembalikan default` + disabled/stubbed `Uji dengan contoh surat`), and `Tambah Arsip Surat` shows the `AI scan` button with a non-blocking `"Fitur AI scan segera aktif"` toast. |
| `OQ-06` `Surat Keluar` Labels & Columns | On `Surat Keluar` tab & form: `Pengirim` label switches to `Tujuan / Penerima`; `Disposisi` column is hidden in table; `Disposisi` button is hidden in `Detail Surat` drawer (`AC-007.2`). |
| `OQ-07` DB, Hosting & Nomor Surat | PostgreSQL 16 (Docker/VPS) + Drizzle ORM. `Nomor Surat` is trimmed, checked for soft warning on duplicate per `(letter_type, year)` (non-blocking warning banner, not hard reject, to accommodate corrected/supplemental letters unless user cancels). |
| `OQ-08` Notifikasi, `Ctrl K`, Ekspor Excel | (a) Bell popover lists unread `DISPOSITION_NEW`, `DISPOSITION_UPDATED`, and `BACKUP_FAILED` (Admin) notifications with mark-as-read; (b) `Ctrl+K` / `Cmd+K` focuses header search input and `Enter` navigates to `/pencarian?q=<query>`; (c) `Ekspor Excel` exports rows matching the active tab & active filters. |
| Storage & Compression (`FR-005`, `FR-018`) | Pluggable `StorageProvider` (`STORAGE_DRIVER=local|gdrive`): full Google Drive OAuth 2.0 (`/e-Arsip`) for production + local filesystem adapter (`./.local-storage`) for local dev/CI. Server-side PDF compression via `/usr/bin/gs` (`-dPDFSETTINGS=/ebook`, 150 DPI); keeps original file if compressed output is not smaller. |

---

## 2. Global Constraints (Apply to Every Phase)

- **Runtime & Framework:** Next.js `16.5.2`, React `19.3.1`, Tailwind CSS `4.3.3`, TypeScript `5`.
- **Next.js 16 Conventions:**
  - Use `src/proxy.ts` exporting `proxy(request: NextRequest)` — NEVER create deprecated `middleware.ts`.
  - `next.config.ts` has `cacheComponents: true` and `reactCompiler: true`: every Server Component that calls `cookies()`, `headers()`, or dynamic DB reads MUST sit inside a `<Suspense>` boundary (see `node_modules/next/dist/docs/app/guides/authentication-with-cache-components.md`).
  - Route Handler dynamic `params` are async (`{ params }: { params: Promise<{ id: string }> }`).
- **Design System (from `PRD.md` & `arsipsurat.fig`):**
  - Desktop target `1280×720` to `1440×900+`, fixed left Sidebar `248px`, top Header `76px`, Drawer width `540px`, nested Modals `440px` / `520px`.
  - Font: `Plus Jakarta Sans` (`next/font/google`), Icons: `lucide-react`.
  - Key tokens: active nav bg `#eef2ff`, text `#4338ca`, indicator dot `#4f46e5`; unread disposition row bg `#fffcfc`; all UI copy in Bahasa Indonesia matching PRD terms verbatim.
- **Security Baseline (`NFR-002`, `NFR-003`):**
  - Never trust file extensions alone: validate both MIME and magic bytes (`%PDF-` for PDF; `FF D8 FF` for JPG/JPEG). Accept `.pdf`, `.jpg`, `.jpeg` only.
  - All `child_process` invocations (`gs`, `pg_dump`, `pg_restore`) MUST use `execFile` with argument arrays — never string-interpolated shell commands.
  - Google Drive OAuth tokens encrypted at rest using AES-256-GCM (`ENCRYPTION_KEY`); never returned to client responses.
  - Every API route enforces `requireSession()` + `requireRole(...)` server-side; file preview/download streams through authorized Next.js routes, never exposing public Drive URLs.

---

## 3. Role-Based Access Control (RBAC) Matrix

| Capability / Module | `ADMIN` | `STAF_TU` | `PIMPINAN` | `BAGIAN` |
| --- | :---: | :---: | :---: | :---: |
| Dashboard (`FR-003`, `FR-004`) | Full | Full | Full | Full (disposisi miliknya) |
| Upload & Kompresi (`FR-005`) | Yes | Yes | No | No |
| Arsip Surat: Read / Preview / Download | All | All | All | All *(or assigned — full read allowed for internal archive)* |
| Arsip Surat: Create / Edit / Soft-Delete / Export | Yes | Yes | Export only | No |
| Kategori Surat & Jenis Dokumen: Create | Yes | Yes | No | No |
| Dokumen Lain: Read / Preview / Download | All | All | All | All |
| Dokumen Lain: Create / Edit / Soft-Delete | Yes | Yes | No | No |
| Pencarian Lintas Arsip (`FR-013`) | Yes | Yes | Yes | Yes |
| Disposisi: Create / Send (`FR-014`) | Yes | Yes | Yes | No |
| Disposisi: View List (`FR-015`) | All | All | All | Only own department |
| Disposisi: Update Status & Follow-up Note | All | All | All | Only own department |
| Pengaturan (Upload Limit, AI Prompt, Drive, Backup/Restore, Users & Bagian) | Yes | No | No | No |

---

## 4. Phase Breakdown & Dependency Graph

```mermaid
flowchart LR
    P1["Phase 1: Foundation, DB, Auth/RBAC, Storage & Upload<br/>(FR-001, FR-002, FR-005, FR-018 core)"] --> P2["Phase 2: Core Archiving, Search & Dashboard<br/>(FR-003, FR-006..FR-013)"]
    P2 --> P3["Phase 3: Disposition, Notifications, Settings & Backup<br/>(FR-004, FR-014..FR-019, OQ-01 Admin UI)"]
    P3 --> P4["Phase 4: Hardening, Security Audit, E2E & Release<br/>(TC-005..TC-010, Production Docker & Cron)"]
```

| Phase | Plan Document | Key Deliverables | Test Gates |
| --- | --- | --- | --- |
| **Phase 1** | [2026-12-17-phase-1-foundation-auth-storage.md](./2026-12-17-phase-1-foundation-auth-storage.md) | Docker Postgres, Drizzle schema & seed, Auth/RBAC + `src/proxy.ts`, Storage adapter (`local` + Google Drive OAuth), Ghostscript PDF compressor, Upload API, App Shell (Sidebar + Header) & `Modal Upload` | Unit + Integration (`TC-002`, Auth/RBAC, Magic Bytes, PDF Compression) |
| **Phase 2** | [2026-12-17-phase-2-core-archiving-search-dashboard.md](./2026-12-17-phase-2-core-archiving-search-dashboard.md) | `Arsip Surat` (tab, filter, pagination, add/edit/soft-delete drawer, inline kategori modal, detail preview/download, Excel export), `Dokumen Lain` (chip filter, creatable combobox, jenis modal), `Pencarian` terpadu, `Dashboard` inti, `Modal Upload -> Drawer` multi-file queue | Unit + Integration (`TC-001`, `TC-003`, `TC-004`, `TC-008`) |
| **Phase 3** | [2026-12-17-phase-3-disposition-settings-backup.md](./2026-12-17-phase-3-disposition-settings-backup.md) | `Disposisi` modal & tracking page (optimistic version lock + follow-up notes), In-app `Notifikasi` popover, Dashboard right panel (`FR-004`), `Pengaturan` (Upload limit, AI prompt stub, Drive connect/disconnect, Users & Bagian CRUD, Backup manual/auto/retry & Restore with pre-restore snapshot) | Integration (`TC-006`, `TC-009`, optimistic lock & restore rollback) |
| **Phase 4** | [2026-12-17-phase-4-hardening-security-release.md](./2026-12-17-phase-4-hardening-security-release.md) | Security & RBAC test suite (`TC-010`), Playwright E2E suite (`TC-005`–`TC-007`), UI polish/a11y/empty-error state audit against `arsipsurat.fig`, Production Dockerfile + backup scheduler worker + UAT sign-off checklist | Full Vitest + Playwright E2E + `npm run build` + `npm run lint` |

---

## 5. Requirement Traceability Across Phase Plans

| PRD Requirement | Owning Phase Plan |
| --- | --- |
| `FR-001` Sidebar, Locked Modules, Quota, Profile | Phase 1 (shell & quota) + Phase 3 (live disposition badge) |
| `FR-002` Global Header (`Ctrl K`, Bell, Upload) | Phase 1 (header + `Ctrl K` + Upload) + Phase 3 (Bell popover) |
| `FR-003` Dashboard KPI, Last Letters, Latest 5 | Phase 2 |
| `FR-004` Dashboard Right Panel (Disposisi & Backup; Agenda hidden in MVP) | Phase 3 |
| `FR-005` Modal Upload Multi-File & PDF Compression | Phase 1 (upload/compress) + Phase 2 (`Lanjut isi detail` queue) |
| `FR-006`–`FR-010` Arsip Surat, Kategori, Detail, Excel Export | Phase 2 |
| `FR-011`–`FR-012` Dokumen Lain & Creatable Jenis Dokumen | Phase 2 |
| `FR-013` Unified Search | Phase 2 |
| `FR-014`–`FR-015` Disposisi Send, Track & Update | Phase 3 |
| `FR-016` Upload Size Limit Setting | Phase 1 (enforced dynamically) + Phase 3 (Settings UI) |
| `FR-017` AI Pembaca Tanggal (`Segera aktif` stub) | Phase 2 (Drawer button stub) + Phase 3 (Settings prompt card) |
| `FR-018` Google Drive OAuth & Quota | Phase 1 (OAuth & StorageProvider) + Phase 3 (Settings card UI) |
| `FR-019` Backup Auto/Manual/Retry & Restore | Phase 3 (engine + UI) + Phase 4 (production cron worker) |
