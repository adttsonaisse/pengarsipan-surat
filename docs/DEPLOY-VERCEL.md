# Deploy e-Arsip ke Vercel + Turso

Arsitektur: aplikasi Next.js di **Vercel**, database **Turso** (libSQL/SQLite), upload besar lewat **Vercel Blob** (penyangga sementara), dokumen disimpan di **Google Drive**, backup/pembersihan dijalankan oleh **Vercel Cron**. Tidak ada Docker dan tidak ada PostgreSQL.

## 1. Database Turso

```bash
turso auth login
turso db locations                  # daftar lokasi; pilih yang Singapore (kode persisnya bisa berbeda per versi CLI)
turso db create earsip --location <kode-lokasi-singapore>
turso db show earsip --url          # -> libsql://earsip-<org>.turso.io  (DATABASE_URL)
turso db tokens create earsip       # -> DATABASE_AUTH_TOKEN
```

> **Region harus sama.** Vercel Function dipasang di `sin1` (Singapore) lewat `vercel.json` (`"regions": ["sin1"]`). Lokasi database Turso harus Singapore juga; kalau tidak, setiap query menyeberang samudra dan transaksi tulis menahan kunci DB selama round trip itu. Jika memilih lokasi Turso lain, ubah `regions` di `vercel.json` ke region Vercel terdekat dengannya.

## 2. Migrasi & admin pertama (dari mesin pengembang)

Migrasi dan bootstrap **tidak** dijalankan oleh Vercel; jalankan dari laptop yang menunjuk ke Turso:

```bash
DATABASE_URL='libsql://earsip-<org>.turso.io' DATABASE_AUTH_TOKEN='<token>' npm run db:migrate

DATABASE_URL='libsql://earsip-<org>.turso.io' DATABASE_AUTH_TOKEN='<token>' \
BOOTSTRAP_ADMIN_EMAIL='admin@instansi.go.id' \
BOOTSTRAP_ADMIN_PASSWORD='<minimal 12 karakter>' \
BOOTSTRAP_ADMIN_NAME='Nama Admin' \
npm run db:bootstrap
```

Jalankan `db:migrate` sebelum setiap deploy yang membawa berkas baru di `drizzle/`. Migrasi `0001` membuat nama bagian unik tanpa membedakan huruf besar/kecil dan gagal bila datanya sudah ganda. Cek dulu; hasilnya harus kosong:

```sql
SELECT lower(name), count(*) FROM departments GROUP BY lower(name) HAVING count(*) > 1;
```

Bootstrap idempoten (data master + `system_settings` default + satu akun ADMIN). Jika `BOOTSTRAP_ADMIN_EMAIL` sudah dipakai akun non-ADMIN, bootstrap gagal (exit 1) tanpa mengubah apa pun. Jangan jalankan `npm run db:seed` di produksi (akun demo dengan kata sandi `Password123!`). Jangan simpan `BOOTSTRAP_*` di Vercel.

## 3. Project Vercel

```bash
vercel login
vercel link                 # hubungkan repo/project
```

1. Di dashboard Vercel → **Storage** → buat **Blob store** dan hubungkan ke project. Ini membuat `BLOB_READ_WRITE_TOKEN` otomatis (ingest upload terikat pada store ini).
2. Set environment variables untuk **Production**:

| Variabel | Nilai / keterangan |
|---|---|
| `DATABASE_URL` | `libsql://earsip-<org>.turso.io` |
| `DATABASE_AUTH_TOKEN` | token dari `turso db tokens create` (wajib untuk `libsql:`/`https:`) |
| `ENCRYPTION_KEY` | 64 hex (`openssl rand -hex 32`). Mengenkripsi token OAuth Google; jangan diganti setelah Drive terhubung. |
| `STORAGE_DRIVER` | `gdrive` |
| `UPLOAD_TRANSPORT` | `blob` (body request Vercel Function dibatasi 4,5 MB; file diunggah browser → Blob → server → Drive) |
| `PDF_COMPRESSION` | `off` (Vercel tidak punya Ghostscript; PDF disimpan tanpa kompresi, `isCompressed=false`) |
| `BLOB_READ_WRITE_TOKEN` | otomatis dari Blob store |
| `CRON_SECRET` | string acak panjang (`openssl rand -hex 32`); Vercel otomatis mengirimnya sebagai `Authorization: Bearer …` ke rute cron |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | dari Google Cloud Console |
| `GOOGLE_REDIRECT_URI` | `https://<domain>/api/integrations/gdrive/callback` |
| `APP_URL` | `https://<domain>` (tanpa `/` di akhir) |
| `APP_TIMEZONE` | `Asia/Jakarta` |

Upload config (transport, kompresi) dikirim server ke klien; **tidak ada** variabel `NEXT_PUBLIC_*` untuk ini.

3. Deploy: `vercel deploy --prod`.

## 4. Google OAuth

Di Google Cloud Console → Credentials → OAuth client (Web): tambahkan **Authorized redirect URI** `https://<domain>/api/integrations/gdrive/callback` (harus sama persis dengan `GOOGLE_REDIRECT_URI`). Aktifkan Google Drive API.

## 5. Cron: Hobby vs Pro

`vercel.json` mendefinisikan dua cron harian (UTC):

| Rute | Jadwal | Waktu WIB |
|---|---|---|
| `/api/cron/backup` | `0 19 * * *` | 02:00 |
| `/api/cron/cleanup-orphans` | `0 20 * * *` | 03:00 |

- **Hobby:** maksimal satu run per hari. Backup otomatis berjalan untuk *occurrence terjadwal terakhir yang belum punya run OTOMATIS berhasil/berjalan*, jadi `backupTime` apa pun di Pengaturan dihormati pada run cron harian berikutnya setelah waktunya lewat (bukan tepat waktu).
- **Pro:** ubah jadwal backup menjadi per jam (`0 * * * *`) agar jam backup presisi.
- Cleanup juga menyapu upload Blob yang ditinggalkan (>2 jam).
- Semua rute cron mewajibkan `Authorization: Bearer $CRON_SECRET`; tanpa header → `401`.

## 6. Smoke test pasca-deploy

Asumsi Turso remote tidak dapat diverifikasi offline, jadi cek manual:

1. Login sebagai admin bootstrap.
2. Pengaturan → hubungkan Google Drive (OAuth) → status `Terhubung`.
3. Upload PDF **>5 MB** lewat UI (jalur Blob) → `Berhasil`; buka pratinjau dan download.
4. `Backup sekarang` → riwayat menampilkan `Berhasil` (label `Manual`).
5. **Restore** backup segar tersebut → berhasil dan atomik; data tetap benar; **admin yang me-restore tetap login**.
6. **FK enforcement** (uji sebenarnya di database Turso, bukan cek level aplikasi):

```bash
turso db shell earsip "PRAGMA foreign_keys"   # harus 1
turso db shell earsip "INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES ('fk-test', 'tidak-ada', 'fk-test', 0, 0)"
# harus GAGAL dengan "FOREIGN KEY constraint failed"
```

   Restore tidak bergantung pada cascade FK (sesi dihapus eksplisit), tetapi integritas data sehari-hari bergantung pada FK aktif.
7. Cron:

```bash
curl -i -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/backup            # 200 JSON
curl -i -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/cleanup-orphans    # 200 JSON
curl -i https://<domain>/api/cron/backup                                                     # 401
```

8. `curl -I https://<domain>/login` → `200` dengan header `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`.
