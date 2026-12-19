import path from 'node:path';

export const REPO_ROOT = path.resolve(__dirname, '../../..');

export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_DATA_DIR = path.join(REPO_ROOT, '.e2e-data');
export const E2E_DB_PATH = path.join(E2E_DATA_DIR, 'e2e.db');
export const E2E_DATABASE_URL = `file:${E2E_DB_PATH}`;
export const E2E_STORAGE_DIR = path.join(REPO_ROOT, '.e2e-storage');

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
  };
}
