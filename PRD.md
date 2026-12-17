# Product Requirements Document (PRD): e-Arsip — Sistem Pengarsipan Surat & Dokumen

---

## 1. Informasi Dokumen

| Atribut | Nilai |
| --- | --- |
| **Nama Produk** | e-Arsip (Pengarsipan Surat) |
| **Judul Dokumen** | Product Requirements Document — e-Arsip v0.1 |
| **Versi** | 0.1 (Draft Awal) |
| **Status** | Draft (Menunggu Review & Persetujuan) |
| **Terakhir Diperbarui** | 16 Desember 2026 |
| **Pemilik Dokumen** | TBD |
| **Stakeholder Terkait** | Product Owner (TBD), UI/UX Designer (TBD), Tim Engineering (TBD), QA Engineer (TBD), Staf Tata Usaha & Pimpinan Instansi (TBD) |
| **Sumber Referensi Utama** | Prototipe desain OpenPencil [arsipsurat.fig](file:///home/adttsonaisse/Documents/Design/arsipsurat.fig) (14 frame) & inisialisasi repositori [package.json](file:///home/adttsonaisse/Documents/Coding/pengarsipan-surat/package.json) |

> [!NOTE]
> Dokumen ini membedakan secara eksplisit antara **Kebutuhan Terkonfirmasi dari Prototipe**, **Asumsi**, **Usulan Teknis**, dan **TBD** (informasi yang belum tersedia dan perlu dikonfirmasi sebelum masuk tahap implementasi penuh).

---

## 2. Ringkasan Eksekutif

- **Pernyataan Masalah:** Pengelolaan surat masuk, surat keluar, disposisi, dan dokumen non-surat di lingkungan instansi/tata usaha rentan terhadap kesulitan pencarian arsip, penomoran surat yang tidak terpantau, tindak lanjut disposisi yang terlewat, ukuran file hasil pindai (PDF) yang membengkak, serta risiko kehilangan data akibat pencadangan yang tidak terstruktur *(sebagian disimpulkan dari fitur prototipe; validasi lapangan: TBD)*.
- **Solusi yang Diusulkan:** **e-Arsip** adalah aplikasi web pengarsipan surat dan dokumen yang menyatukan pencatatan surat masuk & keluar, pengarsipan dokumen lain (proposal, laporan, SOP, kontrak, notulen internal, dll.), pencarian lintas arsip, pelacakan disposisi surat masuk, unggah multi-file dengan kompresi PDF otomatis ke Google Drive, bantuan pembacaan tanggal surat berbasis AI (`AI scan`), serta pencadangan & pemulihan (backup/restore) otomatis maupun manual.
- **Target Pengguna:** Staf Tata Usaha / pengelola arsip sebagai operator utama, Pimpinan / pemberi disposisi, Kepala/Staf Bagian penerima disposisi, serta Administrator Sistem.
- **Nilai Produk:** Mempercepat perekaman & penemuan kembali arsip surat/dokumen, menjaga ketertiban penomoran surat terakhir, memastikan setiap disposisi surat masuk terpantau hingga selesai, menghemat kuota penyimpanan Google Drive melalui kompresi PDF otomatis, dan menjamin keamanan data melalui backup terjadwal.
- **Kriteria Keberhasilan Utama:** Seluruh alur inti pada 6 modul aktif (`Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi`, `Pengaturan`) berjalan andal, terverifikasi terhadap kriteria penerimaan, dan memenuhi target metrik operasional yang akan ditetapkan bersama stakeholder (`TBD`).

---

## 3. Latar Belakang dan Pernyataan Masalah

### 3.1 Fakta dari Prototipe & Konteks Proyek
Berdasarkan inspeksi menyeluruh terhadap [arsipsurat.fig](file:///home/adttsonaisse/Documents/Design/arsipsurat.fig) dan inisialisasi proyek di [pengarsipan-surat](file:///home/adttsonaisse/Documents/Coding/pengarsipan-surat/package.json):
1. Aplikasi dirancang untuk konteks instansi/organisasi pemerintahan atau perkantoran Indonesia (contoh entitas di prototipe: `arsip@instansi.go.id`, *Staf Tata Usaha*, *Kepala Kantor*, *Sekretaris*, *Bagian Kepegawaian*, *Bagian Keuangan*, *Bagian Umum*, *Bagian Perencanaan*, *Kepala Sub Bagian TU*).
2. Seluruh file arsip disimpan pada folder **Google Drive** instansi (`/e-Arsip`) dengan pemantauan kuota penyimpanan.
3. Terdapat 6 modul aktif utama di sidebar (`Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi`, `Pengaturan`) serta 3 modul masa depan yang dikunci dengan label `Segera hadir` (`Administrasi`, `Manajemen Proyek`, `Inventaris`).
4. Inisialisasi proyek web sudah menggunakan **Next.js 16.5.2**, **React 19.3.1**, **Tailwind CSS 4.3.3**, dan **TypeScript 5** (masih berupa template awal tanpa kode fitur).

### 3.2 Identifikasi Masalah & Akar Masalah *(Asumsi Berbasis Prototipe — Perlu Validasi)*
| Aspek | Masalah yang Disasar | Akar Masalah (Asumsi) | Dampak jika Tidak Diselesaikan |
| --- | --- | --- | --- |
| **Penomoran & Perekaman Surat** | Staf kesulitan memantau nomor surat masuk/keluar terakhir dan mencatat metadata secara konsisten. | Pencatatan terpisah antara buku agenda fisik/spreadsheet dan file hasil scan. | Nomor surat ganda/terlewat dan waktu rekam surat menjadi lambat. |
| **Ukuran & Kerapian File Digital** | File scan PDF berukuran besar cepat menghabiskan kuota penyimpanan cloud. | Hasil pemindaian dokumen tidak dikompres dan tidak dibatasi format/ukurannya. | Kuota Google Drive cepat penuh dan proses unggah/unduh lambat. |
| **Tindak Lanjut Disposisi** | Instruksi pimpinan terhadap surat masuk sulit dilacak statusnya (`Belum dibaca`, `Diproses`, `Selesai`) dan batas waktunya. | Distribusi lembar disposisi manual/chat tanpa pelacakan status terpusat. | Surat masuk penting terlambat atau terlewat ditindaklanjuti. |
| **Penemuan Kembali Arsip** | Mencari dokumen lintas surat masuk, surat keluar, dan dokumen pendukung memakan waktu. | Folder penyimpanan tidak terindeks berdasarkan nomor surat, kategori, jenis dokumen, dan rentang tanggal. | Keterlambatan penyajian dokumen saat rapat, audit, atau pelaporan. |
| **Keamanan & Pemulihan Data** | Risiko hilangnya metadata/database arsip atau kegagalan sinkronisasi tidak terdeteksi. | Tidak ada penjadwalan backup otomatis, riwayat status backup, maupun fitur restore. | Hilangnya catatan kearsipan penting saat terjadi gangguan sistem. |

---

## 4. Tujuan Produk dan Metrik Keberhasilan

### 4.1 Tujuan Produk
- **Tujuan Utama (G-01):** Menyediakan sistem pengarsipan digital terpusat untuk surat masuk, surat keluar, dan dokumen non-surat yang terintegrasi dengan Google Drive.
- **Tujuan Operasional (G-02):** Mempercepat perekaman, pengelompokan (kategori/jenis dinamis), dan pencarian arsip lintas kategori.
- **Tujuan Alur Kerja (G-03):** Memastikan seluruh surat masuk yang perlu ditindaklanjuti dapat didisposisikan, dinotifikasikan, dan dipantau statusnya hingga selesai.
- **Tujuan Keandalan & Efisiensi (G-04):** Mengoptimalkan penggunaan penyimpanan melalui kompresi PDF otomatis serta menjaga ketahanan data melalui backup & restore terjadwal.
- **Tujuan Otomatisasi (G-05 — Segera Aktif/V1):** Mempercepat entri metadata tanggal surat melalui fitur `AI scan` yang dapat dikustomisasi prompt-nya.

### 4.2 Kerangka Metrik (North Star & HEART)

> [!IMPORTANT]
> Baseline dan target numerik tidak dibuat-buat tanpa data riset/historis. Seluruh nilai target ditandai `TBD` untuk disepakati bersama Product Owner sebelum rilis.

- **North Star Metric:** Jumlah arsip surat & dokumen yang berhasil terekam lengkap (metadata + file tersimpan di Google Drive) dan ditindaklanjuti tepat waktu per bulan.

| Dimensi (HEART) | Nama Metrik | Definisi | Metode Pengukuran | Indikator | Baseline | Target | Periode |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Task Success** | Tingkat Keberhasilan Upload & Kompresi | Persentase file valid (PDF/JPG ≤ batas MB) yang berhasil dikompres & tersimpan ke Google Drive tanpa error sistem | Log API upload & event client | Leading | TBD | TBD | Mingguan |
| **Task Success** | Waktu Perekaman Surat | Median durasi dari membuka drawer `Tambah Arsip Surat` hingga klik `Simpan Arsip` | Telemetry frontend | Leading | TBD | TBD | Bulanan |
| **Task Success** | Tingkat Penyelesaian Disposisi Tepat Waktu | Persentase disposisi berstatus `Selesai` sebelum atau tepat pada `Batas Waktu` | Query database tabel disposisi | Lagging | TBD | TBD | Bulanan |
| **Engagement** | Keberhasilan Pencarian (Search-to-Action) | Persentase sesi pencarian yang berakhir dengan aksi `Lihat` atau `Download` | Event analytics pencarian | Leading | TBD | TBD | Bulanan |
| **Adoption** | Adopsi Fitur Ekspor & Kategori Kustom | Jumlah ekspor Excel dan penggunaan kategori/jenis dokumen aktif oleh tim TU | Audit log aktivitas | Lagging | TBD | TBD | Bulanan |
| **Retention / Reliability** | Tingkat Keberhasilan Backup Terjadwal | Persentase job backup otomatis yang berstatus `Berhasil` | Log scheduler backup | Lagging | TBD | TBD | Bulanan |
| **Happiness** | Kepuasan Pengguna Internal (CSAT) | Skor kepuasan staf tata usaha dan pimpinan terhadap kemudahan aplikasi | Survei internal pasca-rilis | Lagging | TBD | TBD | Triwulanan |

---

## 5. Target Pengguna dan Persona

| Persona | Peran di Sistem | Tujuan Utama | Kebutuhan | Pain Points (Asumsi) | Hak Akses (Konseptual — Perlu Konfirmasi) | Interaksi Utama |
| --- | --- | --- | --- | --- | --- | --- |
| **P-01: Staf Tata Usaha / Arsiparis** *(contoh di prototipe: Rina Setiawati)* | Operator Arsip | Merekam surat masuk/keluar & dokumen lain secara cepat, memantau nomor surat terakhir, mengekspor laporan Excel | Upload cepat + kompresi PDF otomatis, tambah kategori/jenis dinamis, pencarian cepat (`Ctrl K`), ekspor Excel | Perekaman berulang lambat, file scan kebesaran, sulit mencari surat lama | CRUD Arsip Surat & Dokumen Lain, tambah Kategori/Jenis Dokumen, lihat/kirim Disposisi *(TBD)*, baca Dashboard | Dashboard, Modal Upload, Arsip Surat, Dokumen Lain, Pencarian, Disposisi |
| **P-02: Pimpinan / Pemberi Disposisi** *(contoh di prototipe: Kepala Kantor, Sekretaris)* | Pimpinan | Meninjau surat masuk penting, memberi instruksi disposisi ke satu/beberapa bagian, memantau progres tindak lanjut | Pratinjau surat cepat, multi-select penerima, template instruksi cepat, batas waktu, pantauan status | Sulit melacak apakah disposisi sudah dibaca/dikerjakan | Lihat semua arsip, buat & pantau Disposisi, terima notifikasi | Dashboard, Detail Surat Masuk, Modal Disposisi, halaman Disposisi |
| **P-03: Kepala / Staf Bagian Penerima Disposisi** *(contoh: Bagian Kepegawaian, Keuangan, Umum, Perencanaan, Kasubbag TU)* | Penerima Disposisi | Menerima notifikasi disposisi baru, membaca surat & instruksi, memperbarui status tindak lanjut | Notifikasi jelas, akses lihat/unduh surat terkait, pembaruan status (`Diproses` / `Selesai`) | Disposisi terlewat atau lupa batas waktu | Lihat surat yang didisposisikan kepadanya, ubah status disposisi miliknya *(TBD)* | Dashboard (panel disposisi), halaman Disposisi, Detail Surat |
| **P-04: Administrator Sistem** *(bisa dirangkap Staf TU senior — TBD)* | Admin | Mengelola batas upload, koneksi akun Google Drive, jadwal backup/restore, dan konfigurasi prompt AI | Monitoring kuota Drive, kendali backup manual & restore, manajemen prompt AI & uji coba | Kegagalan backup tidak ketahuan, kuota penuh tiba-tiba | Akses penuh ke seluruh modul + `Pengaturan` (Upload, AI, Google Drive, Backup/Restore) | Pengaturan, Dashboard (status backup) |

---

## 6. Pengalaman Pengguna dan Gambaran Fungsional

### 6.1 Struktur Navigasi & Inventaris Layar Prototipe
Seluruh desain prototipe dibangun untuk layar desktop **1440×900** dengan layout tetap:
- **Sidebar Kiri (248px):** Brand `e-Arsip / Pengarsipan Surat`, 6 menu aktif (`Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi` + badge merah jumlah disposisi belum dibaca/ditindaklanjuti, `Pengaturan`), 3 item terkunci `Modul lain · Segera hadir` (`Administrasi`, `Manajemen Proyek`, `Inventaris`), widget kuota `Google Drive`, serta kartu profil pengguna + tombol `Logout`.
- **Header Atas (76px):** Pencarian cepat global (`Cari judul surat atau dokumen...` dengan pintasan `Ctrl K`), ikon `Notifikasi` (`bell` + dot indikator merah), dan tombol primary CTA `Upload`.

| # | Nama Frame di `arsipsurat.fig` | Tipe Tampilan | Peran Fungsional |
| --- | --- | --- | --- |
| 1 | `Komponen` | Component Library | 6 varian state aktif Sidebar + Header global |
| 2 | `Komponen Interaktif` | Component Library | Segmented Tab `Surat Masuk`/`Surat Keluar`, Select Kategori (Closed/Open), Toggle Switch (Off/On), Stepper `Input Ukuran MB` |
| 3 | `Dashboard` | Halaman Utama | Ringkasan KPI, kartu surat terakhir disimpan (Masuk & Keluar), tabel 5 arsip terbaru, panel aksi hari ini (Disposisi, Agenda, Backup) |
| 4 | `Modal Upload` | Modal Global | Unggah multi-file drag-and-drop (PDF/JPG), kompresi PDF otomatis, status per file (Terpilih/Dikompres/Berhasil/Gagal), lanjut isi detail |
| 5 | `Arsip Surat` | Halaman Daftar | Tab Surat Masuk/Keluar + counter, cari lokal, filter Kategori & Tanggal Surat, tabel arsip, paginasi, `Ekspor Excel`, `Tambah Surat` |
| 6 | `Tambah Arsip Surat` | Drawer Kanan (540px) | Form pencatatan surat (Jenis, Nomor, Judul, Kategori + tombol `+ Kategori`, Pengirim, Tanggal Surat + `AI scan`, Tanggal Rekam otomatis, File + kompresi, Keterangan) |
| 7 | `Modal Tambah Kategori` | Nested Modal (440px) | Penambahan kategori surat baru secara langsung dengan pratinjau chip kategori yang sudah ada |
| 8 | `Detail Surat Masuk + Disposisi` | Drawer (540px) + Modal (520px) | Pratinjau dokumen & metadata surat, tombol Lihat/Download/Disposisi, serta form Disposisi (multi-select penerima + saran pejabat, instruksi cepat & teks maks. 200 karakter, batas waktu) |
| 9 | `Dokumen Lain` | Halaman Daftar | Filter chip jenis dokumen dengan counter, cari judul, tabel dokumen non-surat, paginasi, `+ Jenis Dokumen`, `+ Tambah Dokumen` |
| 10 | `Tambah Dokumen Lain` | Drawer Kanan (540px) | Form pencatatan dokumen lain dengan searchable & creatable combobox `Jenis Dokumen`, dropzone file, keterangan, tanggal rekam otomatis |
| 11 | `Modal Tambah Jenis Dokumen` | Modal (440px) | Penambahan jenis dokumen baru dengan pratinjau chip jenis dokumen yang sudah ada |
| 12 | `Pencarian` | Halaman Pencarian | Pencarian terpadu lintas Surat Masuk, Surat Keluar, dan Dokumen Lain dengan filter jenis, kategori, rentang tanggal, reset, pengurutan, serta pintasan `+ Jenis Dokumen` & `+ Kategori` |
| 13 | `Disposisi` | Halaman Pelacakan | Tab status (`Semua`, `Belum dibaca`, `Diproses`, `Selesai`), pencarian nomor surat/penerima, tabel disposisi dengan highlight baris belum dibaca, tombol buka detail, muat lebih banyak |
| 14 | `Pengaturan` | Halaman Konfigurasi | 4 kartu pengaturan: Batas Ukuran Upload, AI Pembaca Tanggal Surat (`Segera aktif`), Penyimpanan Google Drive, dan Backup & Restore |

### 6.2 Alur Pengguna Utama (User Flows)

#### Alur 1: Perekaman Arsip Surat & Unggah Cepat
```mermaid
flowchart TD
    A["Pengguna di Halaman Mana Pun"] --> B{"Jalur Masuk"}
    B -->|"Klik tombol Upload di Header"| C["Buka Modal Upload"]
    B -->|"Menu Arsip Surat -> Tambah Surat"| F["Buka Drawer Tambah Arsip Surat"]
    C --> D["Seret / Pilih File (PDF atau JPG)"]
    D --> E{"Validasi Format & Ukuran"}
    E -->|"Format bukan PDF/JPG"| E1["Tampilkan Status Gagal (Format Tidak Didukung)"]
    E -->|"Ukuran > Batas MB"| E2["Tampilkan Status Gagal (Ukuran Terlalu Besar + Coba Ulang)"]
    E -->|"Valid (PDF)"| E3["Kompres PDF Otomatis + Progress Bar"]
    E -->|"Valid (JPG)"| E4["Unggah Langsung ke Google Drive"]
    E3 --> E5["Unggah ke Google Drive -> Status Berhasil"]
    E4 --> E5
    E5 --> E6["Klik Lanjut Isi Detail (Pilih Surat / Dokumen Lain - TBD)"]
    E6 --> F
    F --> G["Isi Jenis, Nomor, Judul, Kategori, Pengirim, Tanggal Surat"]
    G -->|"Kategori belum ada"| G1["Klik + Kategori -> Modal Tambah Kategori -> Simpan"]
    G1 --> G
    G -->|"Opsional (V1)"| G2["Klik AI scan -> Ekstrak Tanggal Surat dari Halaman 1"]
    G2 --> G
    G --> H["Klik Simpan Arsip"]
    H --> I["Data Tersimpan, Dashboard & Counter Diperbarui"]
```

#### Alur 2: Tinjau Detail Surat Masuk & Siklus Hidup Disposisi
```mermaid
flowchart LR
    A["Daftar Arsip Surat (Tab Surat Masuk)"] -->|"Klik ikon Lihat"| B["Drawer Detail Surat"]
    B -->|"Klik Lihat"| B1["Buka Dokumen Fullscreen / Viewer"]
    B -->|"Klik Download"| B2["Unduh File dari Google Drive"]
    B -->|"Klik Disposisi"| C["Modal Disposisi Surat"]
    C --> D["Pilih 1+ Penerima / Bagian + Instruksi (<=200 kar.) + Batas Waktu Opsional"]
    D -->|"Klik Kirim Disposisi"| E["Status: Belum dibaca + Kirim Notifikasi Penerima"]
    E --> F["Muncul di Panel Dashboard & Halaman Disposisi (Highlight Merah Muda)"]
    F -->|"Penerima Membuka & Menindaklanjuti (Detail Alur: TBD)"| G["Status: Diproses"]
    G -->|"Penerima Menyelesaikan"| H["Status: Selesai"]
```

### 6.3 State Antarmuka (UI States), Aksesibilitas & Responsivitas
- **Empty States (Wajib Ditangani walau belum digambar di prototipe):**
  - Belum ada surat masuk/keluar terekam (kartu `Surat Terakhir Disimpan` dan tabel menampilkan pesan panduan & CTA `Tambah Surat`).
  - Pencarian / filter menghasilkan `0 hasil` (menampilkan saran reset filter).
  - Tidak ada disposisi belum ditindaklanjuti (menampilkan status kosong positif).
  - Google Drive belum terhubung / terputus (menonaktifkan upload atau menampilkan CTA `Hubungkan Google Drive`).
- **Loading & Progress States:** Skeleton tabel saat memuat data, indikator progres kompresi PDF persentase (`Mengompres PDF… XX%`), spinner saat menyimpan atau menjalankan backup/restore.
- **Error States:** Validasi field wajib inline, kartu error per file pada Modal Upload, riwayat backup gagal dengan alasan (`Gagal, koneksi Drive terputus`) dan aksi `Coba lagi`.
- **Aksesibilitas:** Pintasan keyboard `Ctrl K` untuk fokus pencarian global (sesuai badge `Kbd` di Header), penutupan modal/drawer dengan tombol `Esc`, navigasi keyboard pada dropdown/combobox, dan rasio kontras teks yang memadai.
- **Responsivitas:** Prototipe saat ini hanya mendefinisikan tampilan desktop `1440×900`. Perilaku untuk layar laptop lebih kecil (`1280px` / `1024px` dengan collapsible sidebar) dan tablet/mobile berstatus `TBD`.

---

## 7. Kebutuhan Fungsional

Prioritas menggunakan klasifikasi **MoSCoW** (`Must Have`, `Should Have`, `Could Have`, `Won't Have`) dan fase rilis (`MVP`, `V1`, `Future`).

### Ringkasan Daftar Kebutuhan Fungsional

| ID | Modul | Nama Kebutuhan | Prioritas | Target Rilis |
| --- | --- | --- | --- | --- |
| `FR-001` | Shell & Navigasi | Navigasi Sidebar, Indikator Modul Aktif, Widget Kuota Drive & Profil User | Must Have | MVP |
| `FR-002` | Header Global | Quick Search Global (`Ctrl K`), Indikator Notifikasi & Tombol Upload Cepat | Must Have | MVP |
| `FR-003` | Dashboard | Ringkasan KPI, Kartu Surat Terakhir Disimpan (Masuk & Keluar), & Tabel 5 Arsip Terbaru | Must Have | MVP |
| `FR-004` | Dashboard | Panel "Yang Harus Dilakukan Hari Ini" (Disposisi, Agenda Hari Ini, Status Backup) | Should Have *(Disposisi & Backup: Must Have; Agenda: TBD)* | MVP / V1 |
| `FR-005` | Upload & Kompresi | Modal Upload Multi-File (PDF/JPG), Validasi Ukuran/Format & Kompresi PDF Otomatis | Must Have | MVP |
| `FR-006` | Arsip Surat | Daftar Arsip Surat dengan Tab Masuk/Keluar, Pencarian, Filter Kategori/Tanggal & Paginasi | Must Have | MVP |
| `FR-007` | Arsip Surat | Tambah Arsip Surat (Drawer Form) dengan Tanggal Rekam Otomatis | Must Have | MVP |
| `FR-008` | Arsip Surat | Manajemen Kategori Surat Dinamis (Modal Tambah Kategori) | Must Have | MVP |
| `FR-009` | Arsip Surat | Detail Surat, Pratinjau Dokumen, Lihat Penuh & Unduh File | Must Have | MVP |
| `FR-010` | Arsip Surat | Ekspor Data Arsip Surat ke Format Excel (`.xlsx`) | Should Have | MVP |
| `FR-011` | Dokumen Lain | Daftar Dokumen Lain dengan Filter Chip Jenis + Counter, Pencarian & Paginasi | Must Have | MVP |
| `FR-012` | Dokumen Lain | Tambah Dokumen Lain dengan Searchable/Creatable Combobox & Modal Tambah Jenis Dokumen | Must Have | MVP |
| `FR-013` | Pencarian | Pencarian Terpadu Lintas Arsip (Surat Masuk, Keluar, Dokumen Lain), Filter, Reset & Urutkan | Must Have | MVP |
| `FR-014` | Disposisi | Pembuatan & Pengiriman Disposisi Surat Masuk (Multi-Penerima, Instruksi Cepat, Batas Waktu) | Must Have | MVP |
| `FR-015` | Disposisi | Pemantauan Daftar Disposisi, Filter Status, Pencarian & Pembaruan Status Tindak Lanjut | Must Have | MVP |
| `FR-016` | Pengaturan | Konfigurasi Batas Ukuran Upload Global (MB) | Should Have | MVP |
| `FR-017` | Pengaturan / AI | AI Pembaca Tanggal Surat (`AI scan`), Konfigurasi Prompt & Uji Contoh Surat | Could Have *(berlabel `Segera aktif` di prototipe)* | V1 |
| `FR-018` | Pengaturan / Integrasi | Koneksi Penyimpanan Google Drive, Pemantauan Kuota & Putuskan Koneksi | Must Have | MVP |
| `FR-019` | Pengaturan / Backup | Backup Otomatis Terjadwal, Backup Manual, Riwayat, Coba Lagi & Restore | Should Have | MVP / V1 |

---

### Rincian Kebutuhan Fungsional

#### `FR-001` — Navigasi Sidebar, Modul Terkunci, Widget Kuota & Profil Pengguna
- **Deskripsi:** Menyediakan sidebar tetap (248px) di seluruh halaman untuk berpindah antar 6 modul aktif, menampilkan pratinjau modul yang akan datang, memantau kuota Google Drive, dan menampilkan identitas pengguna aktif serta tombol keluar.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Seluruh pengguna terautentikasi.
- **Prasyarat:** Pengguna telah masuk ke sistem.
- **Perilaku yang Diharapkan:**
  1. Menampilkan 6 item `Menu Utama`: `Dashboard`, `Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi` (beserta badge angka merah untuk disposisi belum dibaca/ditindaklanjuti jika > 0), dan `Pengaturan`.
  2. Menu aktif ditandai sorotan warna `#eef2ff`, teks `#4338ca`, dan titik indikator `#4f46e5`.
  3. Menampilkan seksi `Modul lain` berlabel chip `Segera hadir` berisi 3 item non-aktif berikon kunci (`Administrasi — Agenda, jadwal & usulan rapat`, `Manajemen Proyek`, `Inventaris`) yang tidak dapat dinavigasi (opsional menampilkan tooltip info).
  4. Menampilkan widget `Google Drive` dengan persentase pemakaian, progress bar, dan teks terpakai/total (mis. `9,3 GB dari 15 GB terpakai`).
  5. Menampilkan avatar inisial, nama lengkap, jabatan/peran pengguna, dan tombol `Logout`.
- **Aturan Bisnis:** Item terkunci tidak boleh membuka rute fungsional; angka badge `Disposisi` diperbarui secara konsisten ketika ada disposisi baru atau perubahan status.
- **Penanganan Error:** Jika pengambilan kuota Drive gagal, tampilkan status `"Kuota tidak tersedia"` tanpa memblokir navigasi.
- **User Story Terkait:** `US-001`.

#### `FR-002` — Header Global (Quick Search `Ctrl K`, Notifikasi & Upload Cepat)
- **Deskripsi:** Menyediakan bilah atas konsisten untuk pencarian cepat, akses notifikasi, dan tombol unggah cepat.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Seluruh pengguna terautentikasi.
- **Prasyarat:** Pengguna berada pada halaman aplikasi utama.
- **Perilaku yang Diharapkan:**
  1. Kolom pencarian `"Cari judul surat atau dokumen..."` dapat difokuskan dengan klik atau pintasan keyboard `Ctrl+K` (serta `Cmd+K` di macOS).
  2. Menekan `Enter` pada pencarian global mengarahkan pengguna ke halaman `Pencarian` dengan kata kunci terisi (atau menampilkan command palette/hasil cepat — *perlu konfirmasi di Open Question*).
  3. Ikon `Notifikasi` (`bell`) menampilkan titik merah jika terdapat notifikasi belum dibaca (mis. disposisi baru diterima). Klik ikon membuka panel notifikasi *(layout detail panel: TBD)*.
  4. Klik tombol `Upload` membuka `Modal Upload` (`FR-005`) di atas halaman saat ini.
- **User Story Terkait:** `US-001`, `US-003`, `US-011`.

#### `FR-003` — Dashboard Ringkasan Arsip & Surat Terakhir Disimpan
- **Deskripsi:** Menyajikan ringkasan statistik arsip, nomor surat masuk dan keluar terakhir yang disimpan, serta tabel 5 arsip surat terbaru.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Pimpinan, Penerima Disposisi, Admin.
- **Prasyarat:** Data arsip tersedia di database (atau state kosong jika belum ada data).
- **Perilaku yang Diharapkan:**
  1. Menampilkan sapaan berbasis waktu lokal (`Selamat pagi/siang/sore/malam, [Nama Depan]`) beserta tanggal hari ini.
  2. Menampilkan 3 metrik ringkas: `total arsip` (Surat Masuk + Surat Keluar), `surat bulan ini` (surat yang direkam pada bulan berjalan), dan `dokumen lain` (total item pada modul Dokumen Lain).
  3. Kartu hero `Surat Terakhir Disimpan` (`Diperbarui otomatis`) menampilkan 2 kolom berdampingan: **Surat Masuk terakhir** dan **Surat Keluar terakhir** (berdasarkan `tanggal_rekam` paling baru), masing-masing memuat Nomor Surat, Judul/Perihal, Tanggal & jam rekam, serta tombol `Lihat` untuk membuka Drawer Detail Surat.
  4. Kartu `Arsip Terbaru` menampilkan maksimal 5 surat terakhir yang direkam beserta tautan `Lihat semua ->` ke halaman `Arsip Surat`. Setiap baris memuat: `Nomor Surat`, `Judul / Perihal` (+ sub-teks `Kategori · Format`), badge `Jenis` (`Masuk` / `Keluar`), `Tanggal Rekam`, serta aksi `Lihat` dan `Download`.
- **Aturan Bisnis:** Perhitungan `total arsip` konsisten dengan penjumlahan counter tab `Surat Masuk` + `Surat Keluar` pada halaman `Arsip Surat`.
- **Penanganan Error:** Jika belum ada Surat Masuk atau Surat Keluar, kolom terkait menampilkan placeholder `"Belum ada surat tercatat"`.
- **User Story Terkait:** `US-001`.

#### `FR-004` — Dashboard Panel "Yang Harus Dilakukan Hari Ini"
- **Deskripsi:** Panel sisi kanan Dashboard yang merangkum tugas mendesak harian: disposisi belum ditindaklanjuti, agenda & rapat hari ini, dan status backup terakhir.
- **Prioritas / Rilis:** Disposisi & Status Backup: Must Have (MVP); Widget Agenda & Rapat Hari Ini: TBD (tergantung sumber data — lihat Pertanyaan Terbuka `OQ-04`).
- **Aktor:** Staf Tata Usaha, Pimpinan, Penerima Disposisi, Admin.
- **Perilaku yang Diharapkan:**
  1. **Disposisi belum ditindaklanjuti:** Menampilkan counter total disposisi berstatus `Belum dibaca` atau `Diproses`, daftar maksimal 2 kartu teratas (Nomor Surat, badge status, Judul, Pengirim & waktu relatif), dan tautan `"Lihat [N] disposisi lainnya ->"` ke halaman `Disposisi`.
  2. **Agenda & rapat hari ini:** Menampilkan counter agenda hari ini dan daftar item (Jam, Judul rapat/agenda, Lokasi · Nomor Surat terkait). *(Sumber data perlu klarifikasi di `OQ-04`).*
  3. **Status backup terakhir:** Menampilkan ringkasan status job backup terakhir (ikon & warna hijau jika berhasil / merah jika gagal, waktu backup, jumlah file, total ukuran di Google Drive) dan tautan `Detail` ke halaman `Pengaturan`.
- **User Story Terkait:** `US-001`, `US-012`, `US-016`.

#### `FR-005` — Modal Upload Multi-File & Kompresi PDF Otomatis
- **Deskripsi:** Memungkinkan pengguna mengunggah satu atau beberapa file arsip sekaligus dari mana saja dengan validasi format/ukuran, kompresi PDF otomatis, dan penerusan ke pengisian metadata.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Admin.
- **Prasyarat:** Koneksi Google Drive aktif (`Terhubung`).
- **Perilaku yang Diharapkan:**
  1. Mendukung drag-and-drop dan pemilih file sistem (`pilih file`) untuk satu atau beberapa file sekaligus.
  2. Menampilkan aturan format (`PDF`, `JPG`) dan batas ukuran maksimum yang mengambil nilai konfigurasi dari `Pengaturan` (default `25 MB`).
  3. Setiap file dalam antrean menampilkan state visual yang jelas:
     - `Terpilih` (`Siap diunggah`, dapat dihapus dengan `×`),
     - `Dikompres` (untuk file PDF, menampilkan progress bar & persentase `Mengompres PDF… XX%` + spinner),
     - `Berhasil` (`Berhasil diunggah ke Google Drive` + ikon centang hijau),
     - `Gagal` — ukuran melebihi batas (`Ukuran terlalu besar, maks. [N] MB` + tombol `Coba ulang`),
     - `Gagal` — format tidak didukung (`Format tidak didukung, hanya PDF atau JPG` + tombol hapus `×`).
  4. Footer menampilkan ringkasan agregat status batch (contoh: `1 berhasil · 1 diproses · 2 gagal`), tombol `Batal`, dan tombol `Lanjut isi detail ->`.
- **Aturan Bisnis & Validasi:**
  - Format diterima hanya `application/pdf` (`.pdf`) dan `image/jpeg` (`.jpg` / `.jpeg` — konfirmasi apakah `.jpeg` ikut diterima). Validasi wajib dilakukan di sisi klien (UX cepat) **dan** sisi server (MIME/magic bytes untuk keamanan).
  - Ukuran file divalidasi terhadap nilai `max_upload_size_mb` di Pengaturan sebelum diunggah ke Drive.
  - Tombol `Lanjut isi detail` hanya aktif jika minimal 1 file berstatus `Berhasil` dan tidak ada proses wajib yang menggantung *(konfirmasi alur multi-file pada `OQ-03`)*.
- **Penanganan Error:** Jika koneksi ke Google Drive terputus di tengah unggahan, tandai file sebagai `Gagal` dengan pesan kesalahan jaringan dan sediakan tombol `Coba ulang`.
- **User Story Terkait:** `US-003`.

#### `FR-006` — Daftar Arsip Surat, Filter & Paginasi
- **Deskripsi:** Menampilkan dan memfilter seluruh rekaman Surat Masuk dan Surat Keluar dalam tabel terpaginasi.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Pimpinan, Penerima Disposisi, Admin.
- **Perilaku yang Diharapkan:**
  1. Menyediakan segmented tab `Surat Masuk` dan `Surat Keluar` dengan angka total dinamis masing-masing.
  2. Menyediakan pencarian lokal berdasarkan `Nomor Surat` atau `Judul / Perihal`.
  3. Menyediakan dropdown filter `Kategori` (`Semua kategori` + seluruh kategori aktif) dan filter rentang `Tanggal surat`.
  4. Menampilkan tabel dengan kolom: `Nomor Surat`, `Judul / Perihal` (beserta badge kategori & ikon/format file `PDF`/`JPG`), `Pengirim` *(atau `Tujuan/Penerima` pada Surat Keluar — lihat `OQ-06`)*, `Tgl. Surat`, `Tgl. Rekam`, `Disposisi` (badge status: `Belum didisposisi`, `Belum dibaca`, `Diproses`, `Selesai`), dan `Aksi` (`Lihat`, `Download`).
  5. Menyediakan paginasi (prototipe menampilkan 7 baris per halaman) dengan info rentang (`Menampilkan 1–7 dari 742 surat masuk`) dan navigasi nomor halaman (`‹`, nomor halaman, elipsis, halaman terakhir, `›`).
- **Aturan Bisnis:** Mengubah tab, kata kunci pencarian, kategori, atau rentang tanggal mereset halaman aktif ke halaman `1`.
- **User Story Terkait:** `US-004`.

#### `FR-007` — Tambah Arsip Surat (Drawer Form)
- **Deskripsi:** Form slide-over drawer (540px) untuk merekam data surat masuk atau surat keluar baru beserta lampiran filenya.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Admin.
- **Prasyarat:** Pengguna mengklik `Tambah Surat` di halaman Arsip Surat (atau datang dari `Modal Upload -> Lanjut isi detail`).
- **Perilaku yang Diharapkan:**
  1. Field input yang tersedia:
     - `Jenis Surat` *(wajib)*: Segmented toggle `Surat Masuk` / `Surat Keluar` (hint: `Hanya Masuk / Keluar`).
     - `Nomor Surat` *(wajib)*: Input teks dengan ikon `#`.
     - `Judul / Perihal` *(wajib)*: Input teks.
     - `Kategori` *(wajib)*: Dropdown pilih kategori + tombol `+ Kategori` untuk membuka `FR-008`.
     - `Pengirim` *(wajib)*: Input teks nama instansi/orang *(konfirmasi perubahan label saat Surat Keluar di `OQ-06`)*.
     - `Tanggal Surat` *(wajib)*: Date picker dengan default tanggal hari ini (dapat diubah manual), disertai tombol `AI scan` (lihat `FR-017`).
     - `Tanggal Rekam` *(read-only, terkunci)*: Diisi otomatis oleh sistem saat pencatatan (`DD MMM YYYY · HH.mm`).
     - `File Surat` *(wajib)*: Dropzone PDF/JPG maks. sesuai Pengaturan dengan kompresi PDF otomatis; setelah terpilih/terkompres menampilkan nama file, rasio ukuran sebelum → sesudah (contoh: `8,4 MB → 2,1 MB`), progress bar hijau, ikon selesai, dan tombol hapus (`trash-2`).
     - `Keterangan` *(opsional)*: Textarea catatan tambahan.
  2. Klik `Simpan Arsip` memvalidasi seluruh field wajib, menyimpan metadata ke database, memastikan file tersimpan di folder Google Drive `/e-Arsip`, menutup drawer, dan memperbarui tabel serta counter tab.
- **Validasi & Aturan Bisnis:**
  - Seluruh field bertanda `*` wajib terisi.
  - `Tanggal Rekam` wajib dihasilkan dari timestamp server saat simpan (tidak dapat dimanipulasi klien).
  - Pemeriksaan duplikasi `Nomor Surat` per jenis surat/tahun: tampilkan peringatan atau tolak duplikat *(kebijakan unik vs peringatan: TBD)*.
- **Penanganan Error:** Jika penyimpanan database gagal setelah file terunggah ke Google Drive, sistem harus membersihkan file yatim (orphan cleanup) atau menyimpan status pending agar tidak terjadi inkonsistensi.
- **User Story Terkait:** `US-005`.

#### `FR-008` — Manajemen Kategori Surat Dinamis (Modal Tambah Kategori)
- **Deskripsi:** Memungkinkan pengguna menambahkan kategori surat baru secara langsung tanpa meninggalkan alur kerja form surat atau halaman pencarian.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Admin.
- **Prasyarat:** Pengguna mengklik `+ Kategori` dari Drawer `Tambah Arsip Surat` atau header halaman `Pencarian`.
- **Perilaku yang Diharapkan:**
  1. Membuka modal `Tambah Kategori` (440px) dengan input wajib `Nama Kategori`.
  2. Menampilkan daftar chip `"Kategori yang sudah ada"` (default awal sesuai prototipe: `SK`, `Notulen`, `Nota Dinas`, `Undangan`, `Surat Tugas`, `Surat Edaran`, `Laporan`).
  3. Klik `Simpan Kategori` menyimpan kategori baru ke master data, menutup modal, dan langsung memunculkan serta (jika dipicu dari drawer) memilih kategori baru tersebut di dropdown `Kategori`.
- **Validasi:** Nama kategori tidak boleh kosong, spasi berlebih di-trim, dan tidak boleh duplikat (case-insensitive, mis. `"nota dinas"` dianggap sama dengan `"Nota Dinas"`).
- **User Story Terkait:** `US-006`.

#### `FR-009` — Detail Surat, Pratinjau Dokumen, Lihat Penuh & Unduh File
- **Deskripsi:** Menampilkan rincian metadata surat beserta pratinjau dokumen dalam drawer kanan (540px) dengan aksi cepat lihat penuh, unduh, dan buat disposisi.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Pimpinan, Penerima Disposisi, Admin.
- **Perilaku yang Diharapkan:**
  1. Membuka drawer `Detail Surat` ketika pengguna mengklik tombol `Lihat` (`eye`) atau baris surat pada Dashboard, Arsip Surat, atau Pencarian.
  2. Menampilkan badge jenis (`Surat Masuk` / `Surat Keluar`), `Nomor Surat`, `Judul / Perihal`, area pratinjau dokumen (`PDF`/`JPG`), dan grid metadata (`Kategori`, `Pengirim`, `Tanggal surat`, `Tanggal rekam`, serta `Keterangan` jika terisi).
  3. Footer menyediakan tombol `Lihat` (membuka dokumen ukuran penuh di viewer/tab baru), `Download` (mengunduh file asli/terkompres dengan nama file yang jelas), dan tombol primary `Disposisi` (khusus untuk `Surat Masuk`).
- **Aturan Bisnis:** Tombol `Disposisi` hanya tersedia untuk `Surat Masuk` sesuai catatan prototipe (*"Buat disposisi dari detail surat masuk"*).
- **Penanganan Error:** Jika file tidak ditemukan di Google Drive atau gagal dimuat untuk pratinjau, tampilkan pesan error informatif dengan tombol muat ulang.
- **User Story Terkait:** `US-007`.

#### `FR-010` — Ekspor Data Arsip Surat ke Excel
- **Deskripsi:** Memungkinkan pengguna mengunduh rekapitulasi daftar arsip surat dalam format spreadsheet Excel (`.xlsx`).
- **Prioritas / Rilis:** Should Have / MVP.
- **Aktor:** Staf Tata Usaha, Pimpinan, Admin.
- **Prasyarat:** Pengguna berada pada halaman `Arsip Surat`.
- **Perilaku yang Diharapkan:**
  1. Klik tombol `Ekspor Excel` menghasilkan file `.xlsx` berisi kolom metadata arsip (`Nomor Surat`, `Jenis Surat`, `Judul / Perihal`, `Kategori`, `Pengirim/Tujuan`, `Tanggal Surat`, `Tanggal Rekam`, `Status Disposisi`, `Keterangan`, `Format File`).
  2. Secara default mengekspor data sesuai tab & filter aktif *(konfirmasi apakah ada opsi ekspor semua data pada `OQ-08`)*.
- **Penanganan Error:** Jika hasil filter kosong (0 baris), tombol non-aktif atau tampilkan pesan `"Tidak ada data untuk diekspor"`.
- **User Story Terkait:** `US-008`.

#### `FR-011` — Daftar Dokumen Lain, Filter Chip & Paginasi
- **Deskripsi:** Mengelola dan menampilkan daftar dokumen non-surat (proposal, laporan, SOP, kontrak, notulen internal, dll.).
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Pimpinan, Admin.
- **Perilaku yang Diharapkan:**
  1. Menampilkan deretan chip filter `Jenis Dokumen` disertai jumlah dokumen pada tiap jenis (`Semua`, `Proposal`, `Laporan`, `SOP`, `Kontrak`, `Notulen Internal`, `Lainnya`, serta jenis kustom yang ditambahkan).
  2. Menyediakan input pencarian lokal `"Cari judul dokumen..."`.
  3. Menampilkan tabel dengan kolom: `Judul Dokumen` (ikon tipe file + judul + meta `Format · Ukuran`), `Jenis Dokumen` (badge berwarna), `Keterangan` (tampilkan `-` bila kosong), `Tgl. Rekam`, dan `Aksi` (`Lihat`, `Download`).
  4. Menyediakan paginasi (7 baris/halaman di prototipe) beserta info rentang total.
- **User Story Terkait:** `US-009`.

#### `FR-012` — Tambah Dokumen Lain (Combobox Creatable) & Modal Tambah Jenis Dokumen
- **Deskripsi:** Menyediakan form perekaman dokumen non-surat dengan combobox jenis dokumen yang dapat dicari dan dibuat langsung, plus modal terpisah untuk menambah jenis dokumen.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Staf Tata Usaha, Admin.
- **Perilaku yang Diharapkan:**
  1. Drawer `Tambah Dokumen Lain` (540px) memuat field: `Judul Dokumen` *(wajib)*, `Jenis Dokumen` *(wajib)*, `File Dokumen` *(wajib, PDF/JPG + kompresi PDF otomatis)*, `Keterangan` *(opsional)*, dan `Tanggal Rekam` *(otomatis, terkunci)*.
  2. Field `Jenis Dokumen` menggunakan **searchable combobox** yang memfilter daftar jenis dokumen berdasarkan ketikan pengguna, menampilkan jumlah dokumen yang sudah memakai jenis tersebut (contoh: `Laporan · 72 dok.`), dan menyediakan opsi di bagian bawah `"+ Tambah jenis “[query]”"` untuk membuat jenis baru secara instan.
  3. Tombol `+ Jenis dokumen` (di drawer, header `Dokumen Lain`, dan header `Pencarian`) membuka `Modal Tambah Jenis Dokumen` (440px) dengan input `Nama Jenis Dokumen` *(wajib)* dan tampilan chip jenis yang sudah ada.
- **Validasi:** Nama jenis dokumen tidak boleh kosong dan tidak boleh duplikat (case-insensitive).
- **User Story Terkait:** `US-010`.

#### `FR-013` — Pencarian Terpadu Lintas Arsip
- **Deskripsi:** Menyediakan halaman pencarian sentral untuk menemukan Surat Masuk, Surat Keluar, dan Dokumen Lain dalam satu hasil gabungan.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Seluruh pengguna terautentikasi.
- **Perilaku yang Diharapkan:**
  1. Menyediakan search bar utama dengan tombol hapus input (`×`) dan tombol `Cari` (serta submit via `Enter`).
  2. Menyediakan segmented filter jenis arsip: `Semua`, `Surat Masuk`, `Surat Keluar`, `Dokumen Lain`.
  3. Menyediakan filter `Kategori` (menyesuaikan kategori surat dan/atau jenis dokumen), filter `Rentang tanggal`, dan tombol `Reset` untuk mengembalikan seluruh filter ke kondisi awal.
  4. Menampilkan jumlah hasil (`[N] hasil untuk “[query]”`), dropdown pengurutan (`Urutkan: Terbaru`, serta opsi `Terlama` / `Relevansi` / `Judul A–Z` — *detail opsi urut: TBD*).
  5. Tabel hasil menampilkan: `Judul` (beserta sub-teks `Nomor Surat` untuk surat atau `—` untuk Dokumen Lain), badge `Jenis` (`Surat Masuk`, `Surat Keluar`, `Dokumen Lain`), `Kategori / Jenis`, `Tanggal`, serta tombol `Lihat` dan `Download`.
  6. Header halaman juga menyediakan pintasan `+ Jenis Dokumen` dan `+ Kategori`.
- **Aturan Bisnis:** Pencarian minimal mencocokkan `Judul / Perihal`, `Nomor Surat`, `Pengirim`, dan `Keterangan` (case-insensitive).
- **User Story Terkait:** `US-011`.

#### `FR-014` — Pembuatan & Pengiriman Disposisi Surat Masuk
- **Deskripsi:** Memungkinkan pemberi disposisi meneruskan surat masuk kepada satu atau beberapa penerima/bagian dengan instruksi singkat dan batas waktu opsional.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Pimpinan, Staf Tata Usaha *(konfirmasi batasan peran pada `OQ-01`)*.
- **Prasyarat:** Pengguna membuka Drawer `Detail Surat` dari sebuah `Surat Masuk` dan mengklik `Disposisi`.
- **Perilaku yang Diharapkan:**
  1. Membuka `Modal Disposisi Surat` (520px) dengan konteks nomor & judul surat di header.
  2. Field `Penerima / Bagian` *(wajib, minimal 1)*: multi-select dengan chip tag yang dapat dihapus (`×`) dan dropdown saran autocomplete yang menampilkan nama bagian/jabatan beserta nama pejabat/PIC (contoh: `Bagian Keuangan — Kabag: Dedi Pratama`, `Kepala Sub Bagian TU — Agus Salim`, termasuk opsi `Semua Bagian`).
  3. Field `Instruksi Singkat` *(wajib, maks. 200 karakter)*: dilengkapi penghitung karakter real-time (`XX/200`), 5 chip cepat (`Tindak lanjuti`, `Pelajari`, `Hadiri`, `Koordinasikan`, `Arsipkan`) yang dapat mengisi/menambahkan teks instruksi, dan textarea bebas.
  4. Field `Batas Waktu` *(opsional)*: date picker.
  5. Klik `Kirim Disposisi` membuat catatan disposisi berstatus awal `Belum dibaca`, memperbarui status disposisi pada surat terkait, menaikkan counter badge sidebar, dan mengirim notifikasi dalam aplikasi kepada seluruh penerima.
- **Validasi:** Minimal 1 penerima dipilih; instruksi tidak kosong dan panjangnya `≤ 200` karakter; jika `Batas Waktu` diisi, tidak boleh sebelum tanggal hari ini *(disarankan — konfirmasi)*.
- **User Story Terkait:** `US-012`.

#### `FR-015` — Pemantauan Daftar & Status Tindak Lanjut Disposisi
- **Deskripsi:** Menyediakan halaman khusus untuk memantau seluruh disposisi surat masuk berdasarkan status dan memperbarui progres tindak lanjutnya.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Pimpinan, Penerima Disposisi, Staf Tata Usaha, Admin.
- **Perilaku yang Diharapkan:**
  1. Menyediakan tab filter status dengan counter: `Semua`, `Belum dibaca` (merah), `Diproses` (amber), dan `Selesai` (hijau).
  2. Menyediakan pencarian lokal berdasarkan `Nomor Surat` atau `Penerima / Bagian`.
  3. Menampilkan tabel: `Surat Masuk` (Nomor Surat + tanggal disposisi + Judul), `Penerima / Bagian`, `Instruksi`, `Batas Waktu`, badge `Status`, dan tombol `Buka` (`chevron-right`).
  4. Baris berstatus `Belum dibaca` diberi penekanan latar belakang `#fffcfc` agar mudah dikenali.
  5. Footer menampilkan jumlah data tampil (`Menampilkan 7 dari 12 disposisi`) dan tombol `Muat lebih banyak` (load-more pagination).
  6. Klik tombol `Buka` (`chevron-right`) membuka tampilan detail surat & tindak lanjut disposisi sehingga penerima dapat memperbarui status (`Belum dibaca` → `Diproses` → `Selesai`) *(detail UI panel tindak lanjut perlu dikonfirmasi di `OQ-02`)*.
  7. Menampilkan banner info `"Buat disposisi dari detail surat masuk"` untuk mengarahkan pengguna ke alur pembuatan disposisi yang benar.
- **Aturan Bisnis:** Ketika disposisi multi-penerima dikirim, setiap penerima memiliki status pelacakan masing-masing; status ringkas pada tabel `Arsip Surat` mencerminkan agregasi status disposisi surat tersebut (`Belum didisposisi` jika 0 disposisi; `Selesai` jika seluruh penerima selesai; selain itu `Diproses` / `Belum dibaca`).
- **User Story Terkait:** `US-013`.

#### `FR-016` — Pengaturan Batas Ukuran Upload Global
- **Deskripsi:** Memungkinkan administrator mengatur batas maksimal ukuran file unggahan (dalam MB) yang berlaku seragam untuk `Arsip Surat` dan `Dokumen Lain`.
- **Prioritas / Rilis:** Should Have / MVP.
- **Aktor:** Administrator Sistem.
- **Perilaku yang Diharapkan:**
  1. Kartu `Upload File` di halaman `Pengaturan` menyediakan komponen stepper `Input Ukuran MB` (tombol `-`, input angka, label unit `MB`, tombol `+`) dengan nilai awal `25 MB`.
  2. Klik `Simpan Perubahan` di header Pengaturan menyimpan nilai baru dan langsung menerapkannya pada validasi `Modal Upload`, `Tambah Arsip Surat`, dan `Tambah Dokumen Lain`.
- **Validasi:** Batas minimum `1 MB`, batas maksimum teknis `TBD` (menyesuaikan batas payload server/hosting, mis. 50–100 MB).
- **User Story Terkait:** `US-014`.

#### `FR-017` — Pengaturan & Eksekusi AI Pembaca Tanggal Surat (`AI scan`)
- **Deskripsi:** Menyediakan kemampuan ekstraksi otomatis `Tanggal Surat` dari halaman pertama file surat terunggah menggunakan prompt AI yang dapat dikonfigurasi dan diuji di halaman Pengaturan. *(Berlabel `Segera aktif` pada kartu Pengaturan di prototipe).*
- **Prioritas / Rilis:** Could Have / V1 *(konfirmasi target rilis di `OQ-05`)*.
- **Aktor:** Staf Tata Usaha (pengguna tombol `AI scan`), Administrator Sistem (konfigurasi prompt).
- **Perilaku yang Diharapkan:**
  1. Di `Pengaturan -> AI Pembaca Tanggal Surat`, admin dapat menyunting `Prompt AI` (maksimal `1.000` karakter dengan counter real-time `XXX/1000`).
  2. Tersedia prompt bawaan (default) sistem sesuai teks prototipe:
     > *"Baca halaman pertama surat dan temukan tanggal surat (bukan tanggal diterima atau tanggal cap). Kembalikan dalam format DD-MM-YYYY. Jika ada lebih dari satu tanggal, pilih yang berada di dekat nomor surat atau tanda tangan."*
  3. Tombol `Kembalikan default` memulihkan isi prompt ke teks bawaan.
  4. Tombol `Uji dengan contoh surat` memungkinkan admin menguji prompt terhadap file contoh (PDF/JPG) dan melihat hasil tanggal yang diekstrak beserta status keberhasilannya.
  5. Di Drawer `Tambah Arsip Surat`, saat file surat sudah diunggah, klik tombol `AI scan` pada field `Tanggal Surat` memanggil layanan AI untuk membaca halaman pertama file dan mengisi otomatis nilai `Tanggal Surat` (tetap dapat disunting manual oleh pengguna).
- **Penanganan Error:** Jika fitur belum diaktifkan, file belum diunggah, atau AI gagal mendeteksi tanggal valid, tampilkan pesan non-blokir sehingga pengguna tetap dapat memilih tanggal secara manual.
- **User Story Terkait:** `US-015` (detail lengkap di Bagian 11).

#### `FR-018` — Koneksi Penyimpanan Google Drive & Pemantauan Kuota
- **Deskripsi:** Menghubungkan aplikasi dengan akun Google Drive instansi sebagai penyimpanan file arsip utama dan memantau pemakaian kuota secara berkala.
- **Prioritas / Rilis:** Must Have / MVP.
- **Aktor:** Administrator Sistem.
- **Perilaku yang Diharapkan:**
  1. Menampilkan status koneksi (`Terhubung` hijau / `Terputus` merah), alamat email akun Google Drive (`arsip@instansi.go.id`), path folder target (`/e-Arsip`), dan waktu sinkronisasi terakhir.
  2. Menampilkan kuota terpakai secara numerik (`9,3 GB dari 15 GB (62%)`) dan progress bar (disinkronkan dengan widget kuota di Sidebar).
  3. Menyediakan tombol `Putuskan` (dengan dialog konfirmasi risiko!) untuk memutus integrasi OAuth/akun, dan tombol `Hubungkan Google Drive` saat status terputus.
- **Aturan Bisnis:** Pemutusan koneksi Google Drive tidak boleh menghapus file yang sudah ada di Google Drive; saat terputus, fitur unggah baru dan backup otomatis ditangguhkan dengan pesan peringatan jelas.
- **User Story Terkait:** `US-016`.

#### `FR-019` — Backup Otomatis, Backup Manual, Riwayat & Restore
- **Deskripsi:** Mengelola pencadangan database dan metadata arsip secara terjadwal maupun manual, melihat riwayat eksekusi, mengulang backup yang gagal, dan memulihkan (restore) dari titik cadangan yang berhasil.
- **Prioritas / Rilis:** Should Have / MVP–V1.
- **Aktor:** Administrator Sistem.
- **Perilaku yang Diharapkan:**
  1. Menampilkan banner `Status terakhir` (berhasil/gagal, timestamp, jumlah file, total ukuran).
  2. Menyediakan toggle `Jadwal backup otomatis` (`On`/`Off`), dropdown `Frekuensi` (mis. `Setiap hari`, `Setiap minggu`, `Setiap bulan` — *opsi lengkap: TBD*), dan pemilih `Jam` (contoh: `02.00`).
  3. Tombol `Backup sekarang` memicu job backup manual secara asinkron dengan indikator proses berjalan.
  4. Tombol `Restore` (utama maupun per baris riwayat yang berhasil) membuka dialog konfirmasi tingkat tinggi sebelum melakukan pemulihan snapshot database & metadata.
  5. Daftar `Riwayat backup` (dengan tautan `Lihat semua`) menampilkan timestamp, pemicu (`Otomatis` / `Manual`), ukuran cadangan, status (`circle-check` hijau / `circle-x` merah), pesan kegagalan (contoh: `Gagal, koneksi Drive terputus`), serta tombol `Restore` (untuk sukses) atau `Coba lagi` (untuk gagal).
- **Aturan Bisnis:** Sebelum proses `Restore` dieksekusi, sistem wajib membuat snapshot pengaman (pre-restore backup) dan meminta konfirmasi eksplisit dari Admin agar tidak terjadi kehilangan data tidak sengaja.
- **User Story Terkait:** `US-016`.

---

## 8. User Stories dan Kriteria Penerimaan

### `US-001` — Pantau Ringkasan Harian & Nomor Surat Terakhir (`FR-001`, `FR-002`, `FR-003`, `FR-004`)
> **As a** Staf Tata Usaha, **I want to** melihat statistik arsip, nomor surat masuk/keluar terakhir, 5 arsip terbaru, dan daftar tugas hari ini di Dashboard, **so that** saya dapat segera mengetahui penomoran terakhir dan prioritas pekerjaan harian.

- **AC-001.1 (Happy Path):** Given pengguna sudah login dan memiliki data surat masuk & keluar, When pengguna membuka `Dashboard`, Then sistem menampilkan total arsip, jumlah surat bulan ini, jumlah dokumen lain, kartu `Surat Masuk` terakhir & `Surat Keluar` terakhir dengan nomor surat + waktu rekam, serta tabel maksimal 5 arsip terbaru.
- **AC-001.2 (Navigasi Cepat):** Given kartu `Surat Terakhir Disimpan` tampil, When pengguna mengklik `Lihat` pada kartu Surat Masuk, Then Drawer `Detail Surat` terbuka untuk surat tersebut.
- **AC-001.3 (Empty State):** Given database belum memiliki arsip surat sama sekali, When pengguna membuka `Dashboard`, Then counter menampilkan `0` dan kartu/tabel menampilkan empty state tanpa error.

### `US-002` — Pindah Modul & Akses Modul Terkunci (`FR-001`)
> **As a** pengguna, **I want to** berpindah antar modul aktif melalui sidebar dan mengetahui modul mana yang belum tersedia, **so that** navigasi aplikasi jelas dan tidak membingungkan.

- **AC-002.1:** Given pengguna di halaman `Dashboard`, When pengguna mengklik `Arsip Surat`, Then halaman `Arsip Surat` dimuat dan indikator aktif berpindah ke `Arsip Surat`.
- **AC-002.2:** Given item `Administrasi`, `Manajemen Proyek`, atau `Inventaris` berlabel `Segera hadir` di sidebar, When pengguna mengkliknya, Then halaman tidak berpindah dan item tetap berstatus terkunci.

### `US-003` — Unggah Multi-File dengan Validasi & Kompresi PDF (`FR-002`, `FR-005`)
> **As a** Staf Tata Usaha, **I want to** mengunggah beberapa file PDF/JPG sekaligus dengan kompresi PDF otomatis, **so that** file cepat tersimpan ke Google Drive dan menghemat kuota penyimpanan.

- **AC-003.1 (Happy Path PDF):** Given batas ukuran upload `25 MB` dan Google Drive terhubung, When pengguna memilih file `scan-sk.pdf` berukuran `18,6 MB`, Then sistem menampilkan status `Dikompres` dengan progress bar, mengompres PDF, mengunggah ke Drive, dan mengubah status menjadi `Berhasil`.
- **AC-003.2 (Happy Path JPG):** Given file `foto-undangan.jpg` berukuran `1,2 MB`, When file diunggah, Then sistem langsung mengunggah ke Google Drive dan menampilkan status `Berhasil`.
- **AC-003.3 (Validasi Ukuran Berlebih):** Given batas ukuran upload `25 MB`, When pengguna memilih `laporan.pdf` berukuran `31,4 MB`, Then file ditolak dengan status `Gagal`, pesan `"Ukuran terlalu besar, maks. 25 MB"`, dan tidak dikirim ke Google Drive.
- **AC-003.4 (Validasi Format Ditolak):** Given pengguna memilih `data-pegawai.xlsx`, When file ditambahkan ke dropzone, Then file ditolak dengan status `Gagal` dan pesan `"Format tidak didukung, hanya PDF atau JPG"`.
- **AC-003.5 (Ringkasan Batch):** Given antrean memiliki 1 file berhasil, 1 diproses, dan 2 gagal, Then footer menampilkan ringkasan `"1 berhasil · 1 diproses · 2 gagal"`.

### `US-004` — Jelajah, Filter & Paginasi Arsip Surat (`FR-006`)
> **As a** Staf Tata Usaha, **I want to** memisahkan tampilan Surat Masuk dan Surat Keluar serta memfilternya berdasarkan kata kunci, kategori, dan tanggal surat, **so that** saya dapat menemukan daftar surat tertentu dengan cepat.

- **AC-004.1:** Given pengguna berada di `Arsip Surat`, When pengguna beralih dari tab `Surat Masuk` ke `Surat Keluar`, Then tabel memuat ulang daftar Surat Keluar dan paginasi direset ke halaman 1.
- **AC-004.2:** Given filter `Kategori = Nota Dinas` dan `Tanggal surat = 01 – 15 Des 2026` diterapkan, When tabel dimuat, Then seluruh baris yang tampil memenuhi kedua filter tersebut dan info total diperbarui.

### `US-005` — Rekam Arsip Surat Baru (`FR-007`)
> **As a** Staf Tata Usaha, **I want to** mencatat metadata surat baru beserta file hasil kompresi di drawer `Tambah Arsip Surat`, **so that** surat resmi terdokumentasi dengan tanggal rekam otomatis dari sistem.

- **AC-005.1 (Happy Path):** Given semua field wajib (`Jenis Surat`, `Nomor Surat`, `Judul / Perihal`, `Kategori`, `Pengirim`, `Tanggal Surat`, `File Surat`) terisi valid, When pengguna mengklik `Simpan Arsip`, Then surat tersimpan dengan `Tanggal Rekam` otomatis dari server, drawer tertutup, baris baru muncul di urutan teratas, dan counter tab bertambah `1`.
- **AC-005.2 (Validasi Gagal):** Given `Nomor Surat` atau `File Surat` kosong, When pengguna mengklik `Simpan Arsip`, Then penyimpanan dibatalkan dan pesan validasi tampil di bawah field yang belum diisi.
- **AC-005.3 (Read-only Tanggal Rekam):** Given drawer `Tambah Arsip Surat` terbuka, Then field `Tanggal Rekam` tidak dapat disunting pengguna dan menampilkan ikon kunci.

### `US-006` — Tambah Kategori Surat Baru secara Inline (`FR-008`)
> **As a** Staf Tata Usaha, **I want to** menambahkan kategori surat baru langsung dari form tambah surat, **so that** saya tidak kehilangan data form yang sedang diisi.

- **AC-006.1 (Happy Path):** Given pengguna mengisi form di Drawer `Tambah Arsip Surat` dan mengklik `+ Kategori`, When pengguna memasukkan `"Memo Pimpinan"` dan mengklik `Simpan Kategori`, Then modal tertutup, data form sebelumnya tetap utuh, dan `"Memo Pimpinan"` langsung tersedia & terpilih di dropdown `Kategori`.
- **AC-006.2 (Validasi Duplikat):** Given kategori `"Nota Dinas"` sudah ada, When pengguna memasukkan `"nota dinas"` dan klik `Simpan Kategori`, Then sistem menolak dan menampilkan pesan `"Kategori sudah ada"`.

### `US-007` — Lihat Detail, Pratinjau & Unduh Surat (`FR-009`)
> **As a** pengguna, **I want to** melihat pratinjau dokumen dan metadata lengkap surat dari drawer detail serta mengunduhnya, **so that** saya dapat memeriksa isi surat tanpa harus selalu mengunduh file terlebih dahulu.

- **AC-007.1:** Given pengguna mengklik ikon `Lihat` pada baris surat `112/SM/XII/2026`, Then Drawer `Detail Surat` tampil memuat pratinjau dokumen, metadata (`Kategori`, `Pengirim`, `Tanggal surat`, `Tanggal rekam`), tombol `Lihat`, `Download`, dan `Disposisi` (jika Surat Masuk).
- **AC-007.2:** Given surat berjenis `Surat Keluar`, When Drawer `Detail Surat` dibuka, Then tombol `Disposisi` tidak ditampilkan.

### `US-008` — Ekspor Rekap Arsip Surat ke Excel (`FR-010`)
> **As a** Staf Tata Usaha, **I want to** mengekspor data arsip surat ke file Excel, **so that** saya dapat membuat laporan kearsipan periodik dengan mudah.

- **AC-008.1:** Given terdapat minimal 1 arsip surat sesuai filter aktif, When pengguna mengklik `Ekspor Excel`, Then browser mengunduh file `.xlsx` yang memuat seluruh baris hasil filter dengan header kolom lengkap.

### `US-009` & `US-010` — Kelola & Tambah Dokumen Lain beserta Jenis Dokumen (`FR-011`, `FR-012`)
> **As a** Staf Tata Usaha, **I want to** mengelompokkan dan menambahkan dokumen non-surat (proposal, laporan, SOP, kontrak, dll.) dengan jenis dokumen yang dapat dicari atau dibuat langsung, **so that** arsip non-surat tetap terorganisir terpisah dari buku surat.

- **AC-009.1:** Given pengguna di halaman `Dokumen Lain`, When pengguna mengklik chip `Laporan (72)`, Then tabel hanya menampilkan dokumen berjenis `Laporan`.
- **AC-010.1 (Creatable Combobox):** Given pengguna mengetik `"Kajian Teknis"` pada combobox `Jenis Dokumen` di drawer `Tambah Dokumen Lain` dan belum ada kecocokan persis, When pengguna memilih opsi `"+ Tambah jenis “Kajian Teknis”"`, Then jenis baru dibuat dan langsung terpilih pada field `Jenis Dokumen`.
- **AC-010.2 (Validasi Duplikat Jenis):** Given jenis `"Proposal"` sudah ada, When pengguna menambah `"proposal"` di `Modal Tambah Jenis Dokumen`, Then sistem menampilkan pesan error duplikasi.

### `US-011` — Pencarian Lintas Arsip (`FR-013`)
> **As a** pengguna, **I want to** mencari surat masuk, surat keluar, dan dokumen lain sekaligus dari satu halaman pencarian dengan filter dan pengurutan, **so that** saya tidak perlu memeriksa satu per satu modul saat lupa jenis arsipnya.

- **AC-011.1 (Pintasan Keyboard):** Given pengguna berada di halaman mana pun, When pengguna menekan `Ctrl+K`, Then fokus berpindah ke kolom pencarian global di Header.
- **AC-011.2 (Filter & Reset):** Given pengguna mencari `"rapat koordinasi"`, memfilter `Jenis = Surat Masuk`, dan `Rentang tanggal = 01 Nov – 15 Des 2026`, When pengguna mengklik `Reset`, Then seluruh filter kembali ke default (`Semua`, `Semua kategori`, rentang default) dan hasil diperbarui.

### `US-012` — Kirim Disposisi Surat Masuk (`FR-014`)
> **As a** Pimpinan / pemberi disposisi, **I want to** mendisposisikan surat masuk ke satu atau lebih bagian dengan instruksi singkat dan batas waktu opsional, **so that** tindak lanjut dapat segera dikerjakan oleh pihak yang berwenang.

- **AC-012.1 (Happy Path):** Given pengguna berada di Drawer `Detail Surat Masuk`, When pengguna klik `Disposisi`, memilih `Bagian Kepegawaian` dan `Sekretaris`, mengklik chip `Tindak lanjuti` + melengkapi instruksi (`≤ 200` karakter), memilih batas waktu `19 Desember 2026`, dan klik `Kirim Disposisi`, Then disposisi tersimpan dengan status `Belum dibaca`, penerima mendapat notifikasi, dan badge `Disposisi` di sidebar bertambah.
- **AC-012.2 (Batas Karakter):** Given pengguna mengetik instruksi di Modal Disposisi, Then sistem membatasi panjang maksimal `200` karakter dan menampilkan penghitung `XX/200`.
- **AC-012.3 (Validasi Wajib):** Given belum ada penerima dipilih atau instruksi kosong, When pengguna klik `Kirim Disposisi`, Then pengiriman diblokir dan pesan validasi muncul.

### `US-013` — Pantau & Tindak Lanjuti Disposisi (`FR-015`)
> **As a** Pimpinan atau Penerima Disposisi, **I want to** memfilter daftar disposisi berdasarkan status (`Belum dibaca`, `Diproses`, `Selesai`) dan memperbarui status tindak lanjutnya, **so that** tidak ada instruksi surat masuk yang terlewat.

- **AC-013.1:** Given terdapat 3 disposisi `Belum dibaca`, When pengguna mengklik tab `Belum dibaca (3)`, Then hanya 3 disposisi tersebut yang tampil dengan penandaan visual highlight.
- **AC-013.2 (Perubahan Status):** Given penerima membuka disposisi berstatus `Belum dibaca`, When penerima menandai sebagai `Diproses` atau `Selesai`, Then status disposisi, counter tab, badge sidebar, dan status kolom `Disposisi` pada `Arsip Surat` diperbarui secara konsisten.

### `US-014` — Ubah Batas Ukuran Upload (`FR-016`)
> **As an** Administrator, **I want to** mengubah batas ukuran file upload dalam MB di Pengaturan, **so that** kebijakan kapasitas file dapat disesuaikan dengan kebutuhan instansi.

- **AC-014.1:** Given Admin mengubah `Batas ukuran upload` dari `25 MB` menjadi `15 MB` dan mengklik `Simpan Perubahan`, When pengguna mencoba mengunggah file `18 MB` di `Modal Upload`, Then sistem menolak file dengan pesan `"Ukuran terlalu besar, maks. 15 MB"`.

### `US-015` — Konfigurasi & Gunakan AI Pembaca Tanggal Surat (`FR-017`)
> **As a** Staf Tata Usaha / Administrator, **I want to** mengatur prompt AI pembaca tanggal surat, mengujinya pada contoh surat, dan menggunakannya lewat tombol `AI scan`, **so that** pengisian tanggal surat menjadi lebih cepat dan akurat.

- **AC-015.1 (Reset Prompt):** Given Admin telah memodifikasi teks `Prompt AI`, When Admin mengklik `Kembalikan default`, Then textarea kembali berisi prompt bawaan sistem.
- **AC-015.2 (Ekstraksi & Override Manual):** Given file surat sudah terunggah di Drawer `Tambah Arsip Surat` dan fitur AI aktif, When pengguna mengklik `AI scan`, Then field `Tanggal Surat` terisi hasil pembacaan AI dalam format tanggal valid, dan pengguna tetap dapat mengubahnya secara manual sebelum menyimpan.

### `US-016` — Kelola Koneksi Google Drive & Backup/Restore (`FR-018`, `FR-019`)
> **As an** Administrator, **I want to** memantau kuota Google Drive, menjadwalkan backup otomatis, menjalankan backup manual, mengulang backup yang gagal, dan melakukan restore bila diperlukan, **so that** data arsip aman dari risiko kehilangan.

- **AC-016.1 (Backup Manual):** Given Google Drive berstatus `Terhubung`, When Admin mengklik `Backup sekarang`, Then job backup manual dijalankan dan setelah selesai muncul di posisi teratas `Riwayat backup` dengan label `Manual`.
- **AC-016.2 (Coba Lagi Backup Gagal):** Given terdapat entri riwayat berstatus gagal (`Gagal, koneksi Drive terputus`) dan koneksi Drive telah pulih, When Admin mengklik `Coba lagi`, Then sistem menjalankan ulang proses backup dan mencatat hasilnya.
- **AC-016.3 (Konfirmasi Restore):** Given Admin mengklik `Restore` pada satu entri riwayat yang berhasil, Then sistem menampilkan dialog konfirmasi eksplisit (termasuk peringatan bahwa data saat ini akan diganti) sebelum memproses pemulihan.

---

## 9. Kebutuhan Non-Fungsional

> [!NOTE]
> Angka ambang batas (SLA/SLO) spesifik di bawah ini ditandai `TBD` jika belum disepakati dengan stakeholder agar tidak mengarang benchmark tanpa bukti.

| ID | Kategori | Kebutuhan | Ambang / Standar |
| --- | --- | --- | --- |
| `NFR-001` | **Performa** | Waktu muat halaman daftar, pencarian lintas arsip, dan kompresi PDF tidak boleh membekukan UI (kompresi berjalan asinkron/worker dengan progress bar). | Target waktu respons API & p95 pencarian: `TBD` |
| `NFR-002` | **Keamanan** | Autentikasi sesi aman (HTTP-only cookie / token terenkripsi), kontrol akses berbasis peran (RBAC), validasi file sisi server berdasarkan MIME & magic bytes (bukan ekstensi saja), proteksi CSRF/XSS/SQLi, serta penyimpanan token OAuth Google Drive & API key AI terenkripsi di server (tidak pernah terekspos ke klien). | OWASP Top 10 baseline; detail kebijakan password/SSO: `TBD` |
| `NFR-003` | **Privasi** | File surat instansi berpotensi memuat data pribadi pegawai/masyarakat (PII). Akses file Google Drive harus melalui endpoint terotorisasi (atau izin folder terbatas) — bukan link publik terbuka. Kebijakan retensi/penghapusan data dan pengiriman dokumen ke layanan AI eksternal harus mendapat persetujuan instansi. | Kepatuhan UU PDP Indonesia (jika relevan): `TBD` |
| `NFR-004` | **Keandalan** | Transaksi simpan metadata & unggah file harus atomik secara fungsional (tidak meninggalkan file yatim atau rekaman tanpa file). Backup otomatis terjadwal memiliki mekanisme pencatatan status gagal & pemulihan (restore) dengan snapshot pra-restore. | Target uptime & RPO/RTO: `TBD` |
| `NFR-005` | **Skalabilitas** | Seluruh tabel daftar (`Arsip Surat`, `Dokumen Lain`, `Pencarian`, `Disposisi`) wajib menggunakan paginasi server-side dan indeks database pada kolom pencarian/filter (`nomor_surat`, `judul`, `tanggal_surat`, `tanggal_rekam`, `status`). | Proyeksi pertumbuhan volume arsip/tahun: `TBD` |
| `NFR-006` | **Aksesibilitas** | Mendukung navigasi keyboard (`Ctrl+K`, `Tab`, `Enter`, `Esc`), label form eksplisit, indikator fokus terlihat, dan kontras warna teks sesuai standar aksesibilitas web. | Target WCAG 2.1 Level AA *(usulan — konfirmasi: TBD)* |
| `NFR-007` | **Kompatibilitas** | Berjalan penuh pada peramban desktop modern (Chrome, Edge, Firefox versi terbaru) pada resolusi desktop minimal `1280×720` hingga `1440×900+`. | Dukungan tablet/mobile: `TBD` |

---

## 10. Spesifikasi Teknis

### 10.1 Arsitektur Sistem *(Konseptual / Usulan)*

```mermaid
flowchart TB
    User["Browser Pengguna (Next.js App)"] --> App["Web App & API Layer (Next.js 16 / Backend API)"]
    App --> Auth["Layanan Autentikasi & RBAC (TBD)"]
    App --> DB[("Database Relasional: Metadata, Disposisi, Pengaturan, Audit (TBD)")]
    App --> Compress["Pipeline Kompresi PDF (Server-side / Worker - TBD)"]
    App --> GDrive["Google Drive API (Folder /e-Arsip & Snapshot Backup)"]
    App --> Scheduler["Job Scheduler (Backup Otomatis Terjadwal)"]
    Scheduler --> DB
    Scheduler --> GDrive
    App -.->|"Opsional / V1 (AI scan)"| AI["Layanan AI Vision / OCR (TBD)"]
```

### 10.2 Technology Stack
| Lapisan | Status | Teknologi | Catatan |
| --- | --- | --- | --- |
| **Frontend Framework** | **Terkonfirmasi** | Next.js 16.5.2, React 19.3.1, TypeScript 5 | Sudah terinisialisasi di [package.json](file:///home/adttsonaisse/Documents/Coding/pengarsipan-surat/package.json) |
| **Styling** | **Terkonfirmasi** | Tailwind CSS 4.3.3 | Sudah terpasang di repositori; font desain `Plus Jakarta Sans`, ikon bergaya `lucide-react` |
| **Backend / API** | **Usulan / TBD** | Next.js Route Handlers / Server Actions atau Backend terpisah | Perlu keputusan terkait proses kompresi PDF berat & cron backup |
| **Database & ORM** | **TBD** | Usulan: PostgreSQL + Prisma / Drizzle ORM | Mendukung full-text search, relasi terstruktur, dan backup dump (`pg_dump`) |
| **Storage File** | **Terkonfirmasi (dari Prototipe)** | Google Drive API (`/e-Arsip`) | OAuth 2.0 / Service Account (`TBD`) |
| **PDF Compression** | **TBD** | Usulan: Ghostscript / qpdf / pdf-lib (server) atau WASM worker | Harus menjaga keterbacaan teks & tanda tangan hasil scan |
| **Ekspor Excel** | **TBD** | Usulan: `exceljs` / `xlsx` | Pembuatan file `.xlsx` di server/klien |
| **AI Pembaca Tanggal** | **TBD (V1)** | Usulan: Vision LLM (mis. Gemini API) atau OCR lokal | Perlu evaluasi privasi dokumen instansi |

### 10.3 Kebutuhan Data Konseptual (ERD)

> [!NOTE]
> Diagram di bawah ini adalah model data **konseptual** berdasarkan entitas dan atribut yang terlihat pada prototipe, bukan skema fisik database final.

```mermaid
erDiagram
    USER ||--o{ LETTER : "merekam"
    USER ||--o{ OTHER_DOCUMENT : "merekam"
    USER ||--o{ DISPOSITION : "mengirim"
    USER ||--o{ NOTIFICATION : "menerima"
    DEPARTMENT ||--o{ USER : "menaungi"
    DEPARTMENT ||--o{ DISPOSITION_RECIPIENT : "tujuan"

    LETTER_CATEGORY ||--o{ LETTER : "mengelompokkan"
    FILE_ASSET ||--o| LETTER : "lampiran"
    FILE_ASSET ||--o| OTHER_DOCUMENT : "lampiran"
    DOCUMENT_TYPE ||--o{ OTHER_DOCUMENT : "mengelompokkan"

    LETTER ||--o{ DISPOSITION : "memiliki"
    DISPOSITION ||--|{ DISPOSITION_RECIPIENT : "ditujukan_ke"

    USER {
        uuid id PK
        string nama_lengkap
        string email
        string jabatan
        string role
        uuid department_id FK
    }
    DEPARTMENT {
        uuid id PK
        string nama_bagian
        string nama_pejabat_pic
    }
    FILE_ASSET {
        uuid id PK
        string original_filename
        string mime_type
        int original_size_bytes
        int stored_size_bytes
        boolean is_compressed
        string gdrive_file_id
        string gdrive_path
        datetime uploaded_at
    }
    LETTER_CATEGORY {
        uuid id PK
        string nama UK
    }
    LETTER {
        uuid id PK
        enum jenis_surat "MASUK | KELUAR"
        string nomor_surat
        string judul_perihal
        uuid category_id FK
        string pengirim_atau_tujuan
        date tanggal_surat
        datetime tanggal_rekam
        text keterangan
        uuid file_asset_id FK
        uuid created_by FK
    }
    DOCUMENT_TYPE {
        uuid id PK
        string nama UK
        string badge_color
    }
    OTHER_DOCUMENT {
        uuid id PK
        string judul_dokumen
        uuid document_type_id FK
        text keterangan
        datetime tanggal_rekam
        uuid file_asset_id FK
        uuid created_by FK
    }
    DISPOSITION {
        uuid id PK
        uuid letter_id FK
        uuid sender_user_id FK
        string instruksi "max 200 char"
        date batas_waktu
        datetime created_at
    }
    DISPOSITION_RECIPIENT {
        uuid id PK
        uuid disposition_id FK
        uuid department_id FK
        enum status "BELUM_DIBACA | DIPROSES | SELESAI"
        datetime read_at
        datetime completed_at
    }
    NOTIFICATION {
        uuid id PK
        uuid user_id FK
        string tipe
        string judul
        string reference_id
        boolean is_read
        datetime created_at
    }
    BACKUP_JOB {
        uuid id PK
        enum trigger_type "OTOMATIS | MANUAL"
        enum status "BERJALAN | BERHASIL | GAGAL"
        int total_files
        int total_size_bytes
        string gdrive_backup_id
        string error_message
        datetime started_at
        datetime finished_at
    }
    SYSTEM_SETTING {
        string key PK
        int max_upload_size_mb
        text ai_date_prompt
        boolean ai_enabled
        boolean auto_backup_enabled
        string backup_frequency
        string backup_time
        string gdrive_account_email
        string gdrive_root_folder
    }
```

### 10.4 Kebutuhan API & Integrasi *(Usulan Kapabilitas — Belum Menjadi Kontrak Final)*

| Domain Kapabilitas | Operasi Utama yang Dibutuhkan | Autentikasi | Integrasi Eksternal |
| --- | --- | --- | --- |
| **Dashboard** | Ambil ringkasan KPI, surat masuk/keluar terakhir, 5 arsip terbaru, disposisi aktif, status backup terakhir | Wajib | Google Drive (cache kuota) |
| **Upload & File** | Upload file (validasi + kompresi PDF + simpan ke Drive), stream pratinjau file, unduh file, hapus file sementara | Wajib | Google Drive API |
| **Arsip Surat & Kategori** | Daftar surat (filter/paginasi), detail surat, buat surat, ekspor `.xlsx`, daftar & tambah kategori surat | Wajib | Google Drive API |
| **Dokumen Lain & Jenis** | Daftar dokumen (filter/paginasi), detail/unduh, buat dokumen, daftar & tambah jenis dokumen | Wajib | Google Drive API |
| **Pencarian Lintas Arsip** | Query terpadu lintas `Letter` + `OtherDocument` dengan filter jenis, kategori/jenis, rentang tanggal, urutkan | Wajib | — |
| **Disposisi & Notifikasi** | Buat disposisi surat masuk, daftar disposisi (filter status + load-more), ubah status disposisi, ambil/tandai baca notifikasi | Wajib | — |
| **Pengaturan, Drive & Backup** | Baca/simpan pengaturan, OAuth hubungkan/putuskan Google Drive, cek kuota, picu backup manual, coba lagi backup gagal, eksekusi restore, uji/simpan prompt AI | Wajib (Admin) | Google Drive API, AI API (V1) |

### 10.5 Autentikasi & Otorisasi *(Konseptual — Perlu Konfirmasi pada `OQ-01`)*
- **Metode Autentikasi:** `TBD` (pilihan: Email & Password internal, atau Google Workspace SSO).
- **Matriks Hak Akses Usulan:**
  - `Admin`: Seluruh fitur termasuk `Pengaturan`, koneksi Google Drive, Backup/Restore, dan manajemen user/bagian.
  - `Staf Tata Usaha`: Dashboard, Upload, Arsip Surat (lihat/tambah/ekspor), Dokumen Lain (lihat/tambah), Kategori/Jenis Dokumen, Pencarian, Disposisi (lihat/buat sesuai kebijakan).
  - `Pimpinan`: Lihat seluruh arsip, buat & pantau Disposisi, Pencarian, Dashboard.
  - `Penerima Disposisi (Bagian)`: Lihat arsip yang relevan/didisposisikan, perbarui status disposisi yang ditujukan ke bagiannya.

### 10.6 Infrastruktur & Deployment
- **Lingkungan Hosting & CI/CD:** `TBD`.
- **Kebutuhan Operasional Penting:**
  - Diperlukan mekanisme penjadwalan cron (mis. setiap hari pukul `02.00` sesuai zona waktu instansi, mis. WIB/WITA/WIT — `TBD`) untuk menjalankan `Backup Otomatis`.
  - Diperlukan ruang disk sementara (temporary storage) yang aman & auto-cleanup untuk proses kompresi PDF sebelum file diunggah ke Google Drive.
  - Logging terstruktur untuk audit aktivitas (rekam surat, disposisi, ubah pengaturan, backup/restore).

---

## 11. Kebutuhan Sistem AI — AI Pembaca Tanggal Surat (`AI scan`)

> [!IMPORTANT]
> Pada prototipe layar `Pengaturan`, fitur ini berlabel badge **`Segera aktif`** sehingga diposisikan sebagai **Target V1** kecuali stakeholder memprioritaskannya untuk MVP.

### 11.1 Kapabilitas AI
- **Input:** Halaman pertama file surat (`PDF` dirender ke gambar/teks, atau gambar `JPG`) + teks `Prompt AI` aktif dari Pengaturan (maks. `1.000` karakter).
- **Output Terstruktur:** Tanggal surat dalam format standar `DD-MM-YYYY` (dikonversi ke nilai date picker UI `DD MMM YYYY`), opsional disertai tingkat keyakinan/alasan atau status `tidak ditemukan`.
- **Interaksi Pengguna:**
  1. Pada Drawer `Tambah Arsip Surat`, pengguna menekan tombol `AI scan` di dalam field `Tanggal Surat`.
  2. Pada `Pengaturan`, Admin dapat memodifikasi prompt, mengklik `Uji dengan contoh surat`, atau mengklik `Kembalikan default`.

### 11.2 Persyaratan Model, Evaluasi & Keamanan AI
- **Model & Provider:** `TBD` (harus mendukung pembacaan dokumen scan berbahasa Indonesia, termasuk format tanggal Indonesia seperti `"15 Desember 2026"`, `"15/12/2026"`, serta membedakan tanggal surat dari tanggal cap agenda terima).
- **Evaluasi Kualitas:**
  - Dataset uji representatif: minimal `TBD` sampel surat masuk/keluar nyata (scan PDF bersih, scan miring/buram, foto JPG, surat dengan multiple tanggal seperti tanggal surat + tanggal acara + tanggal cap diterima).
  - Metrik evaluasi: Akurasi ekstraksi tanggal tepat (exact match), latensi per permintaan, dan biaya per dokumen (`target: TBD`).
- **Keamanan, Privasi & Fallback:**
  - **Human-in-the-loop:** Hasil `AI scan` **tidak pernah** menyimpan arsip otomatis; nilai hanya mengisi input `Tanggal Surat` dan selalu dapat diperiksa/diubah oleh pengguna.
  - **Validasi Output:** Backend wajib memvalidasi output AI sesuai pola tanggal valid (`DD-MM-YYYY`) dan bukan tanggal mustahil; tolak output bebas/halusinasi.
  - **Proteksi Prompt Injection:** Konten teks/gambar dari surat diperlakukan murni sebagai data (dipisahkan secara ketat dari instruksi sistem) agar teks di dalam surat tidak dapat membajak perilaku model.
  - **Privasi Dokumen:** Sebelum memilih API AI pihak ketiga, pastikan kebijakan zero-data-retention atau pertimbangkan model/OCR self-hosted jika surat instansi bersifat rahasia.
  - **Fallback:** Bila layanan AI timeout, error, atau tidak menemukan tanggal, tampilkan pesan singkat `"Tanggal tidak terdeteksi, silakan pilih manual"` tanpa menghalangi penyimpanan surat.

---

## 12. Edge Cases dan Penanganan Error

| Kasus / Kondisi Abnormal | Modul Terkait | Respons Sistem yang Diharapkan |
| --- | --- | --- |
| File melebihi batas ukuran (mis. > 25 MB) | Upload, Tambah Surat/Dokumen | Tolak di klien & server; tampilkan status `Gagal` dengan pesan `"Ukuran terlalu besar, maks. [N] MB"` dan opsi `Coba ulang` / pilih file lain. |
| Format file bukan PDF/JPG (mis. `.xlsx`, `.docx`, `.exe` diubah ekstensi ke `.pdf`) | Upload, Tambah Surat/Dokumen | Validasi ekstensi + MIME + magic bytes server; tolak dengan pesan `"Format tidak didukung, hanya PDF atau JPG"`. |
| File PDF rusak (corrupt) atau terkunci password | Upload / Kompresi / AI scan | Hentikan kompresi/scan dengan aman; tampilkan pesan jelas (mis. `"File PDF terproteksi kata sandi atau rusak"`) dan tawarkan unggah tanpa kompresi *(TBD)* atau ganti file. |
| Hasil kompresi PDF ternyata tidak lebih kecil dari file asli | Upload / Kompresi | Gunakan file asli (jangan simpan versi lebih besar); tampilkan ukuran akhir apa adanya. |
| Koneksi Google Drive terputus atau token OAuth kedaluwarsa | Upload, Lihat/Download, Backup | Tampilkan status `Terputus` di Pengaturan; gagalkan operasi dengan pesan `"Koneksi Google Drive terputus"` dan tombol `Coba lagi` setelah terhubung kembali. |
| Kuota Google Drive penuh (100%) | Upload, Backup | Gagalkan upload/backup dengan pesan `"Penyimpanan Google Drive penuh"` dan arahkan admin memeriksa kuota di `Pengaturan`. |
| Duplikasi nama Kategori Surat atau Jenis Dokumen (beda huruf besar/kecil atau spasi) | Modal Kategori & Jenis Dokumen | Normalisasi whitespace & cek case-insensitive; tolak pembuatan duplikat dengan pesan validasi. |
| Pengiriman form ganda (double-click tombol `Simpan Arsip` / `Kirim Disposisi`) | Semua Form & Modal | Nonaktifkan tombol submit selama request berlangsung (loading state) + terapkan idempotency di server. |
| Sesi login kedaluwarsa saat pengguna mengisi form panjang | Global | Tahan penutupan paksa tanpa pemberitahuan; arahkan re-autentikasi dengan pesan sesi habis (idealnya mempertahankan draft sementara di memori jika memungkinkan). |
| Pembaruan status disposisi bersamaan oleh dua pengguna | Disposisi | Terapkan validasi state transisi & optimistic/version check agar status terakhir konsisten. |
| Kegagalan di tengah proses `Restore` backup | Pengaturan -> Backup | Rollback otomatis ke snapshot pra-restore agar database tidak berada pada kondisi korup/setengah pulih. |

---

## 13. Kebutuhan Pengujian

| ID Uji | Level Pengujian | Cakupan Verifikasi | Terkait FR |
| --- | --- | --- | --- |
| `TC-001` | Unit & Integration | Validasi field wajib form surat & dokumen, normalisasi duplikasi kategori/jenis, batas 200 karakter instruksi disposisi, batas 1.000 karakter prompt AI | `FR-007`, `FR-008`, `FR-012`, `FR-014`, `FR-017` |
| `TC-002` | Integration & API | Pipeline upload: validasi magic bytes PDF/JPG, validasi batas ukuran dinamis dari Pengaturan, kompresi PDF, dan penyimpanan ke Google Drive (termasuk cleanup saat gagal) | `FR-005`, `FR-016`, `FR-018` |
| `TC-003` | Integration & API | Konsistensi perhitungan KPI Dashboard (`total arsip`, `surat bulan ini`, `dokumen lain`), surat masuk/keluar terakhir, dan 5 arsip terbaru | `FR-003` |
| `TC-004` | Integration & API | Query filter, paginasi server-side, pengurutan, dan reset pada `Arsip Surat`, `Dokumen Lain`, `Pencarian`, dan `Disposisi` | `FR-006`, `FR-011`, `FR-013`, `FR-015` |
| `TC-005` | E2E / UI | Alur penuh: Upload dari Header → isi detail surat → tambah kategori inline → simpan → cek muncul di Dashboard & Arsip Surat | `FR-002`, `FR-005`, `FR-007`, `FR-008` |
| `TC-006` | E2E / UI | Alur penuh: Detail Surat Masuk → kirim Disposisi multi-penerima → verifikasi notifikasi & highlight `Belum dibaca` → ubah status ke `Diproses` & `Selesai` | `FR-009`, `FR-014`, `FR-015` |
| `TC-007` | E2E / UI | Alur Dokumen Lain: filter chip jenis, tambah dokumen dengan creatable combobox, tambah jenis via modal, pratinjau & unduh | `FR-011`, `FR-012` |
| `TC-008` | Integration / API | Ekspor Excel `.xlsx` menghasilkan kolom, encoding karakter Indonesia, dan jumlah baris sesuai filter aktif | `FR-010` |
| `TC-009` | Integration / Ops | Siklus Backup manual, simulasi backup gagal + `Coba lagi`, serta uji `Restore` pada lingkungan staging (memastikan pre-restore snapshot & integritas data) | `FR-019` |
| `TC-010` | Security | Pengujian RBAC antar peran, unggah file berbahaya bermodus `.pdf`/`.jpg`, akses tidak sah ke file Drive/API, serta keamanan token OAuth | `NFR-002`, `NFR-003` |
| `TC-011` | AI Evaluation (V1) | Uji akurasi `AI scan` pada dataset contoh surat Indonesia (berbagai tata letak & tanggal ganda) serta uji fallback saat gagal | `FR-017` |

---

## 14. Risiko dan Mitigasi

| Kategori | Deskripsi Risiko | Probabilitas | Dampak | Tingkat | Strategi Mitigasi | Rencana Kontinjensi |
| --- | --- | --- | --- | --- | --- | --- |
| **Ketergantungan Eksternal** | Perubahan kuota, rate limit, atau token kedaluwarsa pada Google Drive API mengganggu unggah, unduh, dan backup. | Sedang | Tinggi | Tinggi | Gunakan refresh token terkelola, retry dengan backoff, pantau kuota proaktif di Sidebar & Pengaturan, serta beri notifikasi saat kuota mendekati ambang (mis. >85%). | Alihkan sementara ke mode baca-saja untuk upload baru dengan pesan jelas hingga koneksi/kuota diperbarui. |
| **Teknis** | Kompresi PDF agresif menurunkan kualitas teks/tanda tangan/stempel pada surat resmi hasil scan. | Sedang | Tinggi | Tinggi | Tetapkan profil kompresi seimbang (DPI memadai untuk dokumen cetak) dan uji visual pada sampel surat nyata sebelum rilis. | Sediakan opsi fallback mempertahankan file asli bila ukuran masih di bawah batas dan kualitas tidak memenuhi syarat. |
| **Operasional** | Kesalahan penggunaan fitur `Restore` menimpa data arsip terbaru yang baru direkam. | Rendah | Kritis | Tinggi | Batasi akses hanya untuk Admin, wajibkan dialog konfirmasi eksplisit, dan buat snapshot pra-restore otomatis sebelum menimpa database. | Pulihkan kembali dari snapshot pra-restore yang dibuat sesaat sebelum tindakan. |
| **Keamanan & Privasi** | Dokumen surat rahasia instansi dikirim ke layanan AI eksternal saat menggunakan `AI scan`. | Sedang | Tinggi | Tinggi | Validasi kebijakan privasi instansi sebelum mengaktifkan `FR-017`; pilih provider dengan kebijakan no-training / zero-retention atau OCR self-hosted. | Nonaktifkan `AI scan` per konfigurasi dan tetap gunakan input tanggal manual. |
| **Produk / Scope** | Belum lengkapnya desain beberapa layar pendukung (Login, Manajemen User/Bagian, Detail Tindak Lanjut Disposisi, Edit/Hapus) memicu interpretasi berbeda saat pengembangan. | Tinggi | Sedang | Tinggi | Selesaikan seluruh item `Pertanyaan Terbuka` (Bagian 19) dan lengkapi wireframe/keputusan UX sebelum sprint terkait dimulai. | Tandai fitur yang belum diputuskan sebagai V1 agar MVP tetap dapat dirilis tepat waktu. |

---

## 15. Ketergantungan dan Asumsi

### 15.1 Ketergantungan Terkonfirmasi
1. **Google Drive API & Akun Instansi:** Dibutuhkan untuk penyimpanan file arsip (`/e-Arsip`), pembacaan kuota, dan penyimpanan cadangan backup.
2. **Inisialisasi Frontend Next.js:** Proyek di [pengarsipan-surat](file:///home/adttsonaisse/Documents/Coding/pengarsipan-surat/package.json) sudah menggunakan Next.js 16.5.2, React 19.3.1, Tailwind CSS 4.3.3, TypeScript 5.
3. **Desain Referensi:** 14 frame prototipe pada [arsipsurat.fig](file:///home/adttsonaisse/Documents/Design/arsipsurat.fig).

### 15.2 Asumsi yang Perlu Divalidasi
1. **A-01:** Aplikasi digunakan secara internal oleh satu instansi (single-tenant) dengan satu akun Google Drive instansi utama.
2. **A-02:** Daftar `Penerima / Bagian` pada Modal Disposisi berasal dari master data unit/bagian internal yang dikelola administrator.
3. **A-03:** Fitur `AI Pembaca Tanggal Surat` (`Segera aktif`) dapat dirilis menyusul pada **V1** setelah inti pengarsipan MVP stabil.
4. **A-04:** Penggunaan utama aplikasi berada pada komputer desktop kantor (`1280px–1440px+`), sehingga optimalisasi mobile bukan prasyarat MVP.
5. **A-05:** Pengarsipan surat dan dokumen bersifat sensitif sehingga seluruh halaman aplikasi mewajibkan autentikasi (tidak ada halaman arsip publik).

---

## 16. Peta Jalan dan Milestone

> [!NOTE]
> Tanpa tanggal pengiriman atau estimasi durasi yang dibuat-buat; seluruh fase disusun berdasarkan ketergantungan fungsional.

| Fase | Nama Fase | Tujuan | Deliverable Utama | Ketergantungan | Kriteria Selesai |
| --- | --- | --- | --- | --- | --- |
| **Fase 1** | **Fondasi & Integrasi Inti** | Membangun kerangka aplikasi, autentikasi, skema database, dan integrasi penyimpanan Google Drive | Shell Sidebar & Header (`FR-001`, `FR-002`), Auth & RBAC (`OQ-01`), Koneksi Google Drive & Kuota (`FR-018`), pipeline Upload + Kompresi PDF (`FR-005`) | Keputusan stack DB/Auth (`OQ-01`, `OQ-07`), kredensial Google Drive API | Pengguna dapat login, terhubung ke Drive, dan mengunggah + mengompres PDF/JPG dengan validasi lulus `TC-002` |
| **Fase 2** | **Pengarsipan Inti (MVP Core)** | Menyediakan fitur utama pencatatan, pengelompokan, dan penemuan arsip | `Arsip Surat` (`FR-006`–`FR-010`), `Dokumen Lain` (`FR-011`–`FR-012`), `Pencarian` lintas arsip (`FR-013`), `Dashboard` inti (`FR-003`) | Fase 1 selesai, keputusan kolom Surat Keluar (`OQ-06`) & edit/hapus (`OQ-02`) | Seluruh alur rekam, filter, pratinjau, unduh, ekspor Excel, dan pencarian lulus `TC-003`–`TC-008` |
| **Fase 3** | **Disposisi, Pengaturan & Backup** | Melengkapi alur tindak lanjut surat masuk dan keandalan operasional | `Disposisi` (`FR-014`, `FR-015`), Notifikasi (`FR-002`), panel Dashboard (`FR-004`), `Pengaturan` upload & Backup/Restore (`FR-016`, `FR-019`) | Fase 2 selesai, keputusan alur tindak lanjut disposisi (`OQ-02`) & notifikasi (`OQ-08`) | Alur disposisi end-to-end & backup/restore staging lulus `TC-006` & `TC-009` |
| **Fase 4** | **Pengujian, Keamanan & Rilis MVP** | Memastikan stabilitas, keamanan, dan kesiapan produksi MVP | Uji keamanan & RBAC (`TC-010`), UAT bersama Staf Tata Usaha, deployment produksi & monitoring | Fase 3 selesai | Zero bug kritis/major terbuka, sign-off UAT stakeholder |
| **Fase 5** | **V1 — AI Scan & Penyempurnaan** | Mengaktifkan otomatisasi pembacaan tanggal surat dan peningkatan pasca-MVP | Aktivasi `AI Pembaca Tanggal Surat` (`FR-017`, `TC-011`), penyempurnaan responsivitas/fitur lanjutan hasil UAT | Evaluasi akurasi & persetujuan privasi AI (`OQ-05`) | Akurasi AI memenuhi ambang target dan fallback terverifikasi |
| **Future** | **Ekspansi Modul Terkunci** | Pengembangan modul tambahan di sidebar (`Segera hadir`) | PRD terpisah untuk `Administrasi` (Agenda, jadwal & usulan rapat), `Manajemen Proyek`, dan `Inventaris` | MVP & V1 stabil | PRD masing-masing modul disetujui |

---

## 17. Matriks Ketertelusuran (Traceability Matrix)

| Tujuan | User Story | Kebutuhan Fungsional | Kriteria Penerimaan | Pengujian |
| --- | --- | --- | --- | --- |
| `G-01`, `G-02` | `US-001`, `US-002` | `FR-001`, `FR-002`, `FR-003`, `FR-004` | `AC-001.1`–`AC-002.2` | `TC-003`, `TC-005` |
| `G-01`, `G-04` | `US-003`, `US-014` | `FR-005`, `FR-016` | `AC-003.1`–`AC-003.5`, `AC-014.1` | `TC-002`, `TC-005`, `TC-010` |
| `G-01`, `G-02` | `US-004`–`US-008` | `FR-006`–`FR-010` | `AC-004.1`–`AC-008.1` | `TC-001`, `TC-004`, `TC-005`, `TC-008` |
| `G-01`, `G-02` | `US-009`, `US-010` | `FR-011`, `FR-012` | `AC-009.1`–`AC-010.2` | `TC-001`, `TC-004`, `TC-007` |
| `G-02` | `US-011` | `FR-013` | `AC-011.1`–`AC-011.2` | `TC-004` |
| `G-03` | `US-012`, `US-013` | `FR-014`, `FR-015` | `AC-012.1`–`AC-013.2` | `TC-001`, `TC-004`, `TC-006` |
| `G-05` | `US-015` | `FR-017` | `AC-015.1`–`AC-015.2` | `TC-001`, `TC-011` |
| `G-01`, `G-04` | `US-016` | `FR-018`, `FR-019` | `AC-016.1`–`AC-016.3` | `TC-002`, `TC-009`, `TC-010` |

---

## 18. Di Luar Cakupan (Out of Scope)

Item berikut **secara eksplisit dikecualikan** dari cakupan MVP e-Arsip agar mencegah *scope creep*:
1. **Modul `Segera hadir` di Sidebar:**
   - `Administrasi` (Agenda, jadwal & usulan rapat secara penuh)
   - `Manajemen Proyek`
   - `Inventaris`
2. **Format File Non-PDF/JPG:** Unggahan dan pratinjau untuk `.docx`, `.xlsx`, `.pptx`, `.png`, `.zip`, atau file multimedia lainnya (prototipe secara eksplisit membatasi hanya `PDF` dan `JPG`).
3. **Tanda Tangan Elektronik (e-Sign / BSrE) & Pembuatan Draft Surat Otomatis:** Sistem fokus pada pengarsipan surat yang sudah ada, bukan word processor/penandatanganan digital.
4. **Aplikasi Mobile Native (Android/iOS):** Cakupan saat ini adalah aplikasi web desktop.
5. **Penyimpanan Cloud Selain Google Drive:** Integrasi OneDrive, Dropbox, atau S3 tidak termasuk dalam rilis ini.
6. **Multi-Tenancy Lintas Instansi:** Sistem dirancang untuk satu instansi/organisasi per instalasi (kecuali diputuskan lain).

---

## 19. Pertanyaan Terbuka (Open Questions)

| ID | Pertanyaan | Mengapa Penting | Dampak jika Belum Terjawab | Stakeholder | Status |
| --- | --- | --- | --- | --- | --- |
| `OQ-01` | **Autentikasi, Peran (RBAC) & Manajemen User/Bagian:** Bagaimana alur login (email/password vs Google SSO), siapa saja peran pengguna, dan apakah perlu halaman manajemen User & Unit/Bagian? | Prototipe menampilkan profil `Staf Tata Usaha`, tombol `Logout`, dan daftar penerima disposisi (`Bagian Kepegawaian`, `Kepala Kantor`, dll.), tetapi belum memiliki layar Login maupun Manajemen User/Bagian. | Memblokir implementasi keamanan, otorisasi API, dan master data penerima disposisi. *(Kritis)* | Product Owner / Tech Lead | Open |
| `OQ-02` | **Edit/Hapus Arsip & Detail Tindak Lanjut Disposisi:** (a) Apakah surat/dokumen yang sudah direkam boleh diedit atau dihapus (atau bersifat immutable)? (b) Apa saja isi tampilan ketika tombol `Buka` (`chevron-right`) pada halaman `Disposisi` diklik (ubah status saja atau termasuk catatan tindak lanjut/lampiran balasan)? | Kedua alur tidak memiliki frame khusus di prototipe namun sangat memengaruhi alur kerja harian dan kepatuhan audit arsip. | Risiko kesalahan input tidak bisa diperbaiki dan alur penerima disposisi tidak tuntas. *(Kritis)* | Product Owner / Designer | Open |
| `OQ-03` | **Alur `Modal Upload -> Lanjut isi detail`:** Ketika pengguna mengklik `Lanjut isi detail`, bagaimana cara menentukan apakah file masuk ke `Arsip Surat` atau `Dokumen Lain`, dan bagaimana bila lebih dari 1 file berhasil diunggah dalam satu batch? | Modal Upload bersifat global di Header dan mendukung multi-file, sementara form detail terpisah antara Surat dan Dokumen Lain. | Ambiguitas transisi UI setelah unggah batch. *(Major)* | Designer / Product Owner | Open |
| `OQ-04` | **Sumber Data Widget `Agenda & rapat hari ini` di Dashboard:** Karena modul `Administrasi` masih berlabel `Segera hadir` (terkunci), dari mana data widget agenda di Dashboard berasal pada MVP — apakah ditunda, diinput manual via surat `Undangan`, atau disembunyikan dulu di MVP? | Mencegah ketidakkonsistenan antara Dashboard dan sidebar terkunci. | Widget kosong atau perlu penambahan field jadwal baru di form surat. *(Major)* | Product Owner / Designer | Open |
| `OQ-05` | **Target Rilis & Privasi `AI Pembaca Tanggal Surat` (`AI scan`):** Apakah `AI scan` masuk MVP atau V1 (sesuai badge `Segera aktif`), dan apakah dokumen surat diizinkan diproses oleh API AI eksternal atau wajib OCR lokal? | Menentukan arsitektur, biaya API, dan kepatuhan kerahasiaan surat instansi. | Risiko kebocoran data sensitif atau penundaan rilis MVP. *(Major)* | Product Owner / Security | Open |
| `OQ-06` | **Perbedaan Tampilan `Surat Masuk` vs `Surat Keluar`:** Pada tab dan form `Surat Keluar`, apakah label kolom/field `Pengirim` berubah menjadi `Penerima / Tujuan`, dan apakah kolom `Disposisi` tetap ditampilkan atau disembunyikan? | Prototipe hanya menampilkan isi tabel & form untuk kondisi `Surat Masuk`. | Ketidaksesuaian terminologi kearsipan untuk surat keluar. *(Minor–Major)* | Designer / Staf TU | Open |
| `OQ-07` | **Konfirmasi Database, Hosting & Kebijakan Nomor Surat:** Database apa yang digunakan (mis. PostgreSQL/MySQL/Supabase), di mana aplikasi akan di-host, dan apakah `Nomor Surat` otomatis disarankan berurutan (auto-suggest) serta wajib unik? | Menentukan desain skema fisik, strategi cron backup, dan aturan validasi `FR-007`. | Keterlambatan setup infrastruktur Fase 1. *(Major)* | Tech Lead | Open |
| `OQ-08` | **Detail Panel Notifikasi, Quick Search `Ctrl K` & Cakupan Ekspor Excel:** (a) Jenis notifikasi apa saja yang muncul di lonceng Header? (b) Apakah `Ctrl K` membuka modal pencarian instan atau langsung fokus ke halaman `Pencarian`? (c) Apakah `Ekspor Excel` mengekspor hasil filter aktif saja atau seluruh arsip? | Menutup celah detail interaksi di komponen global dan fitur ekspor. | Potensi revisi UI saat QA/UAT. *(Minor)* | Designer / Product Owner | Open |

---

## 20. Persetujuan dan Sign-off

> [!WARNING]
> Dokumen ini masih berstatus **Draft (v0.1)** dan **belum siap implementasi penuh** sampai pertanyaan kritis (`OQ-01`, `OQ-02`, serta keputusan ruang lingkup `OQ-03`–`OQ-07`) dikonfirmasi.

| Peran Review | Nama | Status | Tanggal | Catatan |
| --- | --- | --- | --- | --- |
| **Product Approval** | TBD | Menunggu Review | — | — |
| **Design Review** | TBD | Menunggu Review | — | — |
| **Engineering Review** | TBD | Menunggu Review | — | — |
| **QA Review** | TBD | Menunggu Review | — | — |
| **Stakeholder Instansi** | TBD | Menunggu Review | — | — |
