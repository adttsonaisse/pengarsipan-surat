// Master data shared by the dev seed (src/db/seed.ts) and the production bootstrap (src/db/bootstrap.ts).

export const SEED_DEPARTMENTS = [
  { name: 'Bagian Kepegawaian', picName: 'Siti Rahma' },
  { name: 'Bagian Keuangan', picName: 'Dedi Pratama' },
  { name: 'Bagian Umum', picName: 'Budi Santoso' },
  { name: 'Bagian Perencanaan', picName: 'Hendro Wijaya' },
  { name: 'Kepala Sub Bagian TU', picName: 'Agus Salim' },
] as const;

export const SEED_LETTER_CATEGORIES = [
  'SK',
  'Notulen',
  'Nota Dinas',
  'Undangan',
  'Surat Tugas',
  'Surat Edaran',
  'Laporan',
] as const;

export const SEED_DOCUMENT_TYPES = [
  { name: 'Proposal', badgeColor: 'indigo' },
  { name: 'Laporan', badgeColor: 'blue' },
  { name: 'SOP', badgeColor: 'emerald' },
  { name: 'Kontrak', badgeColor: 'amber' },
  { name: 'Notulen Internal', badgeColor: 'purple' },
  { name: 'Lainnya', badgeColor: 'slate' },
] as const;
