This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started (lokal, tanpa Docker)

Database lokal adalah file libSQL/SQLite; tidak perlu PostgreSQL atau Docker.

```bash
cp .env.example .env          # DATABASE_URL=file:./.data/dev.db
npm install
npm run db:migrate            # buat/migrasi ./.data/dev.db
npm run db:seed               # data demo (akun contoh, kata sandi Password123!)
npm run dev
```

Buka [http://localhost:3000](http://localhost:3000).

Catatan dev: driver file libSQL lokal bersifat sinkron, sehingga transaksi tulis yang lama (mis. restore backup) dapat sebentar memblokir request lain saat development. Ini tidak terjadi di Turso.

### Pengujian

```bash
npx vitest run               # unit
npm run test:integration     # build + `next start` pada file DB sementara yang termigrasi & di-seed (tanpa Docker)
npm run test:e2e             # Playwright; DB ./.e2e-data/e2e.db dibuat ulang tiap run
```

`INTEGRATION_SKIP_BUILD=1` memakai ulang `.next`; `TEST_BASE_URL` memakai server yang sudah berjalan.

## Deploy

Produksi: Vercel + Turso + Vercel Blob + Google Drive. Lihat [`docs/DEPLOY-VERCEL.md`](docs/DEPLOY-VERCEL.md).

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!
