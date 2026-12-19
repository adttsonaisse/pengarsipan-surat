# Checklist UAT e-Arsip (Fase 4 — Rilis)

Dokumen ini memetakan seluruh kriteria penerimaan (`AC-001.1` – `AC-016.3`, total 36 AC) dari `PRD.md` Bagian 8 untuk sign-off UAT oleh stakeholder.

**Cara pakai:** jalankan skenario pada lingkungan UAT (lihat bagian 1), centang `Lulus` atau `Gagal` pada kolom **Status**, lalu catat temuan (tangkapan layar, versi, waktu) pada kolom **Catatan**. Kolom "Skenario" dan "Hasil" dikutip dari PRD; langkah detail ada di PRD Bagian 6.2 dan Bagian 7.

Akun uji (peran): `ADMIN`, `STAF_TU`, `PIMPINAN`, `BAGIAN`. Peran pada tabel adalah peran minimum yang dapat menjalankan skenario.

## 1. Persiapan Lingkungan UAT

### 1.1 Deploy dengan Docker Compose

Prasyarat: Docker Engine + Docker Compose v2, akses internet untuk Google Drive, domain/URL **HTTPS** yang dapat diakses pengguna UAT. **HTTPS wajib:** cookie sesi bersifat `Secure` di produksi, sehingga login gagal lewat HTTP biasa (kecuali `http://localhost`). Pasang reverse proxy TLS (nginx/Caddy/Traefik) di depan `web:3000`; port `web` hanya dipublikasikan ke `127.0.0.1` (proxy berjalan di host yang sama).

```bash
cp .env.production.example .env.production      # isi semua nilai (lihat 1.2)
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

Stack terdiri dari 3 layanan: `postgres` (PostgreSQL 16, volume `earsip_pgdata`), `web` (Next.js standalone, port loopback `127.0.0.1:WEB_PORT`, default 3000) dan `scheduler` (backup otomatis + pembersihan upload yatim). Layanan `web` menjalankan migrasi database (`node dist/db/migrate.mjs`) sebelum server menyala; `scheduler` baru menyala setelah `web` sehat sehingga tidak berpacu dengan migrasi.

Verifikasi cepat: `curl -I https://<domain>/login` (atau `curl -I http://127.0.0.1:3000/login` dari host) → `200` dengan header `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`; `docker compose ... logs scheduler` memuat `[scheduler] started (timezone Asia/Jakarta)`.

### 1.2 Variabel lingkungan (`.env.production`)

| Variabel | Wajib | Keterangan |
|---|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Ya | Kredensial PostgreSQL; `DATABASE_URL` dirakit otomatis oleh compose. |
| `APP_URL` | Ya | URL publik **HTTPS** aplikasi (tanpa `/` di akhir). |
| `ENCRYPTION_KEY` | Ya | 64 karakter hex (`openssl rand -hex 32`). Mengenkripsi token OAuth Google; jangan diganti setelah Drive terhubung. |
| `STORAGE_DRIVER` | Ya | `gdrive` (produksi) atau `local` (volume `earsip_storage`). |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Jika `gdrive` | Kredensial OAuth dari Google Cloud Console. |
| `GOOGLE_REDIRECT_URI` | Ya | Harus sama persis dengan Authorized redirect URI, mis. `https://<host>/api/integrations/gdrive/callback`. |
| `APP_TIMEZONE` | Tidak | Zona waktu scheduler/jam backup (default `Asia/Jakarta`). |
| `WEB_PORT` | Tidak | Port loopback host (`127.0.0.1`) untuk `web` (default 3000); arahkan reverse proxy TLS ke sini. |

Yang sudah ditetapkan di image/compose: `GS_BINARY_PATH=/usr/bin/gs`, `LOCAL_STORAGE_DIR=/app/storage`, `TZ=Asia/Jakarta`, `pg_dump`/`pg_restore` versi 16 tersedia di `PATH`. Jangan commit `.env.production`.

### 1.3 Akun admin pertama

Image produksi tidak berisi `tsx`/sumber TypeScript, dan akun contoh dari `npm run db:seed` (kata sandi `Password123!`) **tidak boleh** dipakai di produksi. Gunakan skrip bootstrap (idempoten) yang ikut dibundel di image: mengisi data master (bagian, kategori surat, jenis dokumen), baris default `system_settings` (termasuk backup otomatis harian 02:00), dan **satu** akun `ADMIN` dari variabel lingkungan.

```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm \
  -e BOOTSTRAP_ADMIN_EMAIL=admin@instansi.go.id \
  -e BOOTSTRAP_ADMIN_PASSWORD='<minimal 12 karakter>' \
  -e BOOTSTRAP_ADMIN_NAME='Nama Admin' \
  web node dist/db/bootstrap.mjs
```

- `BOOTSTRAP_ADMIN_EMAIL` dan `BOOTSTRAP_ADMIN_PASSWORD` (minimal 12 karakter) wajib; `BOOTSTRAP_ADMIN_NAME` opsional.
- Jalankan setelah `web` pernah menyala sekali (migrasi database sudah diterapkan). Aman dijalankan ulang: data master memakai `ON CONFLICT DO NOTHING`, dan jika email admin sudah ada, akun tersebut tidak diubah (kata sandi tidak ditimpa).
- Jangan simpan `BOOTSTRAP_*` di `.env.production`; ganti/hapus riwayat shell setelah selesai. Buat akun pengguna lain dari menu Pengaturan → Pengguna & Bagian.

### 1.4 Prasyarat data uji

- Minimal 1 surat masuk dan 1 surat keluar (agar AC-001.1, AC-007.x, AC-012.x dapat diuji); lingkungan kosong dipakai untuk AC-001.3.
- File uji: `scan-sk.pdf` (≈18,6 MB), `foto-undangan.jpg` (≈1,2 MB), `laporan.pdf` (>25 MB), `data-pegawai.xlsx`.
- Google Drive terhubung (AC-003.x, AC-016.x) dan satu entri riwayat backup gagal (AC-016.2).

## 2. Checklist Kriteria Penerimaan

### US-001 — Pantau Ringkasan Harian & Nomor Surat Terakhir

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-001.1 | _(Happy Path)_ **Given** pengguna sudah login dan memiliki data surat masuk & keluar, **When** pengguna membuka `Dashboard` | Semua pengguna | sistem menampilkan total arsip, jumlah surat bulan ini, jumlah dokumen lain, kartu `Surat Masuk` terakhir & `Surat Keluar` terakhir dengan nomor surat + waktu rekam, serta tabel maksimal 5 arsip terbaru. | ☐ Lulus ☐ Gagal | |
| AC-001.2 | _(Navigasi Cepat)_ **Given** kartu `Surat Terakhir Disimpan` tampil, **When** pengguna mengklik `Lihat` pada kartu Surat Masuk | Semua pengguna | Drawer `Detail Surat` terbuka untuk surat tersebut. | ☐ Lulus ☐ Gagal | |
| AC-001.3 | _(Empty State)_ **Given** database belum memiliki arsip surat sama sekali, **When** pengguna membuka `Dashboard` | Semua pengguna | counter menampilkan `0` dan kartu/tabel menampilkan empty state tanpa error. | ☐ Lulus ☐ Gagal | |

### US-002 — Pindah Modul & Akses Modul Terkunci

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-002.1 | **Given** pengguna di halaman `Dashboard`, **When** pengguna mengklik `Arsip Surat` | Semua pengguna | halaman `Arsip Surat` dimuat dan indikator aktif berpindah ke `Arsip Surat`. | ☐ Lulus ☐ Gagal | |
| AC-002.2 | **Given** item `Administrasi`, `Manajemen Proyek`, atau `Inventaris` berlabel `Segera hadir` di sidebar, **When** pengguna mengkliknya | Semua pengguna | halaman tidak berpindah dan item tetap berstatus terkunci. | ☐ Lulus ☐ Gagal | |

### US-003 — Unggah Multi-File dengan Validasi & Kompresi PDF

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-003.1 | _(Happy Path PDF)_ **Given** batas ukuran upload `25 MB` dan Google Drive terhubung, **When** pengguna memilih file `scan-sk.pdf` berukuran `18,6 MB` | Staf / Admin | sistem menampilkan status `Dikompres` dengan progress bar, mengompres PDF, mengunggah ke Drive, dan mengubah status menjadi `Berhasil`. | ☐ Lulus ☐ Gagal | |
| AC-003.2 | _(Happy Path JPG)_ **Given** file `foto-undangan.jpg` berukuran `1,2 MB`, **When** file diunggah | Staf / Admin | sistem langsung mengunggah ke Google Drive dan menampilkan status `Berhasil`. | ☐ Lulus ☐ Gagal | |
| AC-003.3 | _(Validasi Ukuran Berlebih)_ **Given** batas ukuran upload `25 MB`, **When** pengguna memilih `laporan.pdf` berukuran `31,4 MB` | Staf / Admin | file ditolak dengan status `Gagal`, pesan `"Ukuran terlalu besar, maks. 25 MB"`, dan tidak dikirim ke Google Drive. | ☐ Lulus ☐ Gagal | |
| AC-003.4 | _(Validasi Format Ditolak)_ **Given** pengguna memilih `data-pegawai.xlsx`, **When** file ditambahkan ke dropzone | Staf / Admin | file ditolak dengan status `Gagal` dan pesan `"Format tidak didukung, hanya PDF atau JPG"`. | ☐ Lulus ☐ Gagal | |
| AC-003.5 | _(Ringkasan Batch)_ **Given** antrean memiliki 1 file berhasil, 1 diproses, dan 2 gagal | Staf / Admin | footer menampilkan ringkasan `"1 berhasil · 1 diproses · 2 gagal"`. | ☐ Lulus ☐ Gagal | |

### US-004 — Jelajah, Filter & Paginasi Arsip Surat

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-004.1 | **Given** pengguna berada di `Arsip Surat`, **When** pengguna beralih dari tab `Surat Masuk` ke `Surat Keluar` | Semua pengguna | tabel memuat ulang daftar Surat Keluar dan paginasi direset ke halaman 1. | ☐ Lulus ☐ Gagal | |
| AC-004.2 | **Given** filter `Kategori = Nota Dinas` dan `Tanggal surat = 01 – 15 Des 2026` diterapkan, **When** tabel dimuat | Semua pengguna | seluruh baris yang tampil memenuhi kedua filter tersebut dan info total diperbarui. | ☐ Lulus ☐ Gagal | |

### US-005 — Rekam Arsip Surat Baru

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-005.1 | _(Happy Path)_ **Given** semua field wajib (`Jenis Surat`, `Nomor Surat`, `Judul / Perihal`, `Kategori`, `Pengirim`, `Tanggal Surat`, `File Surat`) terisi valid, **When** pengguna mengklik `Simpan Arsip` | Staf / Admin | surat tersimpan dengan `Tanggal Rekam` otomatis dari server, drawer tertutup, baris baru muncul di urutan teratas, dan counter tab bertambah `1`. | ☐ Lulus ☐ Gagal | |
| AC-005.2 | _(Validasi Gagal)_ **Given** `Nomor Surat` atau `File Surat` kosong, **When** pengguna mengklik `Simpan Arsip` | Staf / Admin | penyimpanan dibatalkan dan pesan validasi tampil di bawah field yang belum diisi. | ☐ Lulus ☐ Gagal | |
| AC-005.3 | _(Read-only Tanggal Rekam)_ **Given** drawer `Tambah Arsip Surat` terbuka | Staf / Admin | field `Tanggal Rekam` tidak dapat disunting pengguna dan menampilkan ikon kunci. | ☐ Lulus ☐ Gagal | |

### US-006 — Tambah Kategori Surat Baru secara Inline

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-006.1 | _(Happy Path)_ **Given** pengguna mengisi form di Drawer `Tambah Arsip Surat` dan mengklik `+ Kategori`, **When** pengguna memasukkan `"Memo Pimpinan"` dan mengklik `Simpan Kategori` | Staf / Admin | modal tertutup, data form sebelumnya tetap utuh, dan `"Memo Pimpinan"` langsung tersedia & terpilih di dropdown `Kategori`. | ☐ Lulus ☐ Gagal | |
| AC-006.2 | _(Validasi Duplikat)_ **Given** kategori `"Nota Dinas"` sudah ada, **When** pengguna memasukkan `"nota dinas"` dan klik `Simpan Kategori` | Staf / Admin | sistem menolak dan menampilkan pesan `"Kategori sudah ada"`. | ☐ Lulus ☐ Gagal | |

### US-007 — Lihat Detail, Pratinjau & Unduh Surat

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-007.1 | **Given** pengguna mengklik ikon `Lihat` pada baris surat `112/SM/XII/2026` | Semua pengguna | Drawer `Detail Surat` tampil memuat pratinjau dokumen, metadata (`Kategori`, `Pengirim`, `Tanggal surat`, `Tanggal rekam`), tombol `Lihat`, `Download`, dan `Disposisi` (jika Surat Masuk). | ☐ Lulus ☐ Gagal | |
| AC-007.2 | **Given** surat berjenis `Surat Keluar`, **When** Drawer `Detail Surat` dibuka | Semua pengguna | tombol `Disposisi` tidak ditampilkan. | ☐ Lulus ☐ Gagal | |

### US-008 — Ekspor Rekap Arsip Surat ke Excel

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-008.1 | **Given** terdapat minimal 1 arsip surat sesuai filter aktif, **When** pengguna mengklik `Ekspor Excel` | Semua pengguna | browser mengunduh file `.xlsx` yang memuat seluruh baris hasil filter dengan header kolom lengkap. | ☐ Lulus ☐ Gagal | |

### US-009 & US-010 — Kelola & Tambah Dokumen Lain beserta Jenis Dokumen

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-009.1 | **Given** pengguna di halaman `Dokumen Lain`, **When** pengguna mengklik chip `Laporan (72)` | Staf / Admin | tabel hanya menampilkan dokumen berjenis `Laporan`. | ☐ Lulus ☐ Gagal | |
| AC-010.1 | _(Creatable Combobox)_ **Given** pengguna mengetik `"Kajian Teknis"` pada combobox `Jenis Dokumen` di drawer `Tambah Dokumen Lain` dan belum ada kecocokan persis, **When** pengguna memilih opsi `"+ Tambah jenis “Kajian Teknis”"` | Staf / Admin | jenis baru dibuat dan langsung terpilih pada field `Jenis Dokumen`. | ☐ Lulus ☐ Gagal | |
| AC-010.2 | _(Validasi Duplikat Jenis)_ **Given** jenis `"Proposal"` sudah ada, **When** pengguna menambah `"proposal"` di `Modal Tambah Jenis Dokumen` | Staf / Admin | sistem menampilkan pesan error duplikasi. | ☐ Lulus ☐ Gagal | |

### US-011 — Pencarian Lintas Arsip

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-011.1 | _(Pintasan Keyboard)_ **Given** pengguna berada di halaman mana pun, **When** pengguna menekan `Ctrl+K` | Semua pengguna | fokus berpindah ke kolom pencarian global di Header. | ☐ Lulus ☐ Gagal | |
| AC-011.2 | _(Filter & Reset)_ **Given** pengguna mencari `"rapat koordinasi"`, memfilter `Jenis = Surat Masuk`, dan `Rentang tanggal = 01 Nov – 15 Des 2026`, **When** pengguna mengklik `Reset` | Semua pengguna | seluruh filter kembali ke default (`Semua`, `Semua kategori`, rentang default) dan hasil diperbarui. | ☐ Lulus ☐ Gagal | |

### US-012 — Kirim Disposisi Surat Masuk

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-012.1 | _(Happy Path)_ **Given** pengguna berada di Drawer `Detail Surat Masuk`, **When** pengguna klik `Disposisi`, memilih `Bagian Kepegawaian` dan `Sekretaris`, mengklik chip `Tindak lanjuti` + melengkapi instruksi (`≤ 200` karakter), memilih batas waktu `19 Desember 2026`, dan klik `Kirim Disposisi` | Pengirim disposisi (Staf/Admin) | disposisi tersimpan dengan status `Belum dibaca`, penerima mendapat notifikasi, dan badge `Disposisi` di sidebar bertambah. | ☐ Lulus ☐ Gagal | |
| AC-012.2 | _(Batas Karakter)_ **Given** pengguna mengetik instruksi di Modal Disposisi | Pengirim disposisi (Staf/Admin) | sistem membatasi panjang maksimal `200` karakter dan menampilkan penghitung `XX/200`. | ☐ Lulus ☐ Gagal | |
| AC-012.3 | _(Validasi Wajib)_ **Given** belum ada penerima dipilih atau instruksi kosong, **When** pengguna klik `Kirim Disposisi` | Pengirim disposisi (Staf/Admin) | pengiriman diblokir dan pesan validasi muncul. | ☐ Lulus ☐ Gagal | |

### US-013 — Pantau & Tindak Lanjuti Disposisi

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-013.1 | **Given** terdapat 3 disposisi `Belum dibaca`, **When** pengguna mengklik tab `Belum dibaca (3)` | Penerima disposisi | hanya 3 disposisi tersebut yang tampil dengan penandaan visual highlight. | ☐ Lulus ☐ Gagal | |
| AC-013.2 | _(Perubahan Status)_ **Given** penerima membuka disposisi berstatus `Belum dibaca`, **When** penerima menandai sebagai `Diproses` atau `Selesai` | Penerima disposisi | status disposisi, counter tab, badge sidebar, dan status kolom `Disposisi` pada `Arsip Surat` diperbarui secara konsisten. | ☐ Lulus ☐ Gagal | |

### US-014 — Ubah Batas Ukuran Upload

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-014.1 | **Given** Admin mengubah `Batas ukuran upload` dari `25 MB` menjadi `15 MB` dan mengklik `Simpan Perubahan`, **When** pengguna mencoba mengunggah file `18 MB` di `Modal Upload` | Admin | sistem menolak file dengan pesan `"Ukuran terlalu besar, maks. 15 MB"`. | ☐ Lulus ☐ Gagal | |

### US-015 — Konfigurasi & Gunakan AI Pembaca Tanggal Surat

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-015.1 | _(Reset Prompt)_ **Given** Admin telah memodifikasi teks `Prompt AI`, **When** Admin mengklik `Kembalikan default` | Admin / Staf | textarea kembali berisi prompt bawaan sistem. | ☐ Lulus ☐ Gagal | |
| AC-015.2 | _(Ekstraksi & Override Manual)_ **Given** file surat sudah terunggah di Drawer `Tambah Arsip Surat` dan fitur AI aktif, **When** pengguna mengklik `AI scan` | Admin / Staf | field `Tanggal Surat` terisi hasil pembacaan AI dalam format tanggal valid, dan pengguna tetap dapat mengubahnya secara manual sebelum menyimpan. | ☐ Lulus ☐ Gagal | |

### US-016 — Kelola Koneksi Google Drive & Backup/Restore

| ID | Skenario (Given / When) | Peran | Hasil yang Diharapkan (Then) | Status | Catatan |
|---|---|---|---|---|---|
| AC-016.1 | _(Backup Manual)_ **Given** Google Drive berstatus `Terhubung`, **When** Admin mengklik `Backup sekarang` | Admin | job backup manual dijalankan dan setelah selesai muncul di posisi teratas `Riwayat backup` dengan label `Manual`. | ☐ Lulus ☐ Gagal | |
| AC-016.2 | _(Coba Lagi Backup Gagal)_ **Given** terdapat entri riwayat berstatus gagal (`Gagal, koneksi Drive terputus`) dan koneksi Drive telah pulih, **When** Admin mengklik `Coba lagi` | Admin | sistem menjalankan ulang proses backup dan mencatat hasilnya. | ☐ Lulus ☐ Gagal | |
| AC-016.3 | _(Konfirmasi Restore)_ **Given** Admin mengklik `Restore` pada satu entri riwayat yang berhasil | Admin | sistem menampilkan dialog konfirmasi eksplisit (termasuk peringatan bahwa data saat ini akan diganti) sebelum memproses pemulihan. | ☐ Lulus ☐ Gagal | |

## 3. Catatan Audit UI, Aksesibilitas & Responsif (Fase 4, Langkah 1)

Audit dilakukan dengan skrip Playwright sementara pada build produksi dengan database E2E kosong (seed saja), akun Admin, viewport `1280×720` dan `1440×900`.

| Pemeriksaan | Hasil |
|---|---|
| `Ctrl+K` memfokuskan pencarian global di 6 rute (`/`, `/arsip-surat`, `/dokumen-lain`, `/pencarian`, `/disposisi`, `/pengaturan`) | Lulus di kedua viewport; kolom pencarian menampilkan ring fokus. |
| `Esc` menutup modal/drawer | Lulus: Modal Upload, drawer Tambah Surat, drawer Tambah Dokumen, popover Notifikasi. Modal/drawer lain (Detail Surat, Detail Dokumen, Disposisi, Tindak Lanjut, Tambah Kategori/Jenis, dialog Pengaturan) memiliki handler `Escape` pada kode, namun **tidak diuji dinamis** karena database audit kosong. |
| Ring fokus keyboard (Tab ×40 per rute) | Tombol, tautan, tab, dan input teks menampilkan ring/outline. Pengecualian yang dinilai wajar: segmen `<input type="date">`/`type="time"` bawaan browser (disorot oleh browser sendiri) dan input angka batas upload (ring dipasang pada pembungkus). |
| Empty state: Dashboard 0 surat, Arsip Surat 0 hasil, Dokumen Lain 0 hasil, Pencarian 0 hasil, Disposisi 0 | Tampil rapi dengan teks panduan; tidak ada error. |
| Banner Google Drive terputus | Tampil ("Terputus" + mode penyimpanan lokal) pada Pengaturan. |
| Overflow horizontal | Tidak ada (`scrollWidth ≤ clientWidth`) di 6 rute × 2 viewport. |

Tidak ada temuan yang memerlukan perbaikan kode. Belum diuji (perlu UAT manual): Esc pada drawer/modal yang berisi data, dialog konfirmasi Restore (butuh riwayat backup), banner Drive terputus pada mode `STORAGE_DRIVER=gdrive`, serta kontras warna formal (WCAG) dan pembaca layar.

## 4. Sign-off

| Peran | Nama | Tanggal | Tanda tangan | Keputusan |
|---|---|---|---|---|
| Product Owner | | | | ☐ Diterima ☐ Diterima dengan catatan ☐ Ditolak |
| Perwakilan Pengguna (Staf TU) | | | | ☐ Diterima ☐ Diterima dengan catatan ☐ Ditolak |
| Pimpinan / Penerima Disposisi | | | | ☐ Diterima ☐ Diterima dengan catatan ☐ Ditolak |
| Administrator Sistem | | | | ☐ Diterima ☐ Diterima dengan catatan ☐ Ditolak |
| Tim Pengembang | | | | ☐ Diserahkan |

**Ringkasan hasil:** ____ lulus / ____ gagal dari 36 AC.  **Temuan terbuka:** ______________________________
