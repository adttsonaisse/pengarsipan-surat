import path from 'node:path';

export const REPO_ROOT = path.resolve(__dirname, '../../..');

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_DB_NAME = 'earsip_e2e';
export const E2E_STORAGE_DIR = path.join(REPO_ROOT, '.e2e-storage');

// Compose postgres credentials (docker-compose.yml). The maintenance DB is used
// only to drop/create the dedicated E2E database; dev data is never touched.
const PG_BASE_URL =
  process.env.E2E_PG_BASE_URL ??
  'postgresql://earsip:earsip_dev_password@localhost:5432';
export const E2E_MAINTENANCE_DB_URL = `${PG_BASE_URL}/postgres`;
export const E2E_DATABASE_URL = `${PG_BASE_URL}/${E2E_DB_NAME}`;

export const E2E_PASSWORD = 'Password123!';

/** Environment shared by the DB prep script and the app server. */
export function buildAppEnv(): Record<string, string> {
  return {
    DATABASE_URL: E2E_DATABASE_URL,
    STORAGE_DRIVER: 'local',
    LOCAL_STORAGE_DIR: E2E_STORAGE_DIR,
    ENCRYPTION_KEY:
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    GS_BINARY_PATH: process.env.GS_BINARY_PATH ?? '/usr/bin/gs',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    GOOGLE_REDIRECT_URI: `http://localhost:${E2E_PORT}/api/integrations/gdrive/callback`,
    APP_URL: `http://localhost:${E2E_PORT}`,
    PG_DUMP_BINARY_PATH: path.join(REPO_ROOT, 'tests/e2e/bin/pg_dump'),
  };
}
