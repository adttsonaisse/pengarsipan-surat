// Bundles the scheduler worker and the production migrator/bootstrap into self-contained
// ESM files so the standalone image needs neither tsx nor the TypeScript sources.
import { build } from 'esbuild';

const shared = {
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  tsconfig: 'tsconfig.json',
  external: ['pg-native'],
  // Bundled CJS code (pg, node-cron, next/server pulled in via the rbac helpers)
  // expects require/__filename/__dirname, which ESM does not provide.
  banner: {
    js: [
      "import { createRequire as __cr } from 'node:module';",
      "import { fileURLToPath as __fu } from 'node:url';",
      "import { dirname as __dn } from 'node:path';",
      'const require = __cr(import.meta.url);',
      'const __filename = __fu(import.meta.url);',
      'const __dirname = __dn(__filename);',
    ].join(' '),
  },
  logLevel: 'info',
};

await build({
  ...shared,
  entryPoints: ['src/workers/scheduler.ts'],
  outfile: 'dist/workers/scheduler.mjs',
});
await build({
  ...shared,
  entryPoints: ['src/db/migrate.ts'],
  outfile: 'dist/db/migrate.mjs',
});
await build({
  ...shared,
  entryPoints: ['src/db/bootstrap.ts'],
  outfile: 'dist/db/bootstrap.mjs',
});
