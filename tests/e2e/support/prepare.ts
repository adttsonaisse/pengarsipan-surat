/**
 * Deterministic E2E environment bootstrap. Runs BEFORE the app server starts
 * (see the webServer command in playwright.config.ts):
 *   1. drop & recreate the dedicated `earsip_e2e` database,
 *   2. run migrations + seed against it,
 *   3. wipe the isolated local storage directory.
 * The dev database (`earsip`) is never modified.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { Client } from 'pg';
import {
  E2E_DB_NAME,
  E2E_MAINTENANCE_DB_URL,
  E2E_STORAGE_DIR,
  REPO_ROOT,
  buildAppEnv,
} from './env';

function runNpm(script: string): void {
  const result = spawnSync('npm', ['run', script], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...buildAppEnv() },
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    throw new Error(`npm run ${script} failed (exit ${result.status})`);
  }
}

async function main(): Promise<void> {
  const admin = new Client({ connectionString: E2E_MAINTENANCE_DB_URL });
  await admin.connect();
  try {
    await admin.query(`DROP DATABASE IF EXISTS ${E2E_DB_NAME} WITH (FORCE)`);
    await admin.query(`CREATE DATABASE ${E2E_DB_NAME}`);
  } finally {
    await admin.end();
  }

  await rm(E2E_STORAGE_DIR, { recursive: true, force: true });
  await mkdir(E2E_STORAGE_DIR, { recursive: true });

  runNpm('db:migrate');
  runNpm('db:seed');
}

main().catch((error) => {
  console.error('[e2e] prepare failed:', error);
  process.exit(1);
});
