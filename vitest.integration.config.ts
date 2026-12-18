import path from 'node:path';
import { defineConfig } from 'vitest/config';

// `npm run test:integration` needs no Docker: globalSetup builds the app and starts
// `next start` on a migrated + seeded temp libSQL file DB (see the file for env switches).

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: ['tests/integration/support/global-setup.ts'],
    // globalSetup sets process.env.TEST_BASE_URL before workers spawn, so they inherit it.
    include: ['tests/integration/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
