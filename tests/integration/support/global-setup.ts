/**
 * Vitest globalSetup for `npm run test:integration`.
 * No Docker / Postgres: builds the app, creates a migrated + seeded libSQL
 * file DB in a temp dir, and starts `next start` against it. The server is
 * stopped (by PID) and the temp dir removed in teardown.
 *
 * - `TEST_BASE_URL` set  -> use that already-running server, start nothing.
 * - `INTEGRATION_SKIP_BUILD=1` -> reuse the existing `.next` build.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const REPO_ROOT = path.resolve(__dirname, '../../..');
const PORT = Number(process.env.INTEGRATION_PORT ?? 3200);

let server: ChildProcess | undefined;
let tmpDir: string | undefined;

function run(cmd: string, args: string[], env: NodeJS.ProcessEnv): void {
  const result = spawnSync(cmd, args, { cwd: REPO_ROOT, env, stdio: 'inherit' });
  if (result.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} failed (exit ${result.status})`);
  }
}

async function waitForServer(baseUrl: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (server?.exitCode !== null && server?.exitCode !== undefined) {
      throw new Error(`next start exited early (code ${server.exitCode})`);
    }
    try {
      const res = await fetch(`${baseUrl}/login`, { redirect: 'manual' });
      if (res.status < 500) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`server did not become ready at ${baseUrl}`);
}

export async function setup(): Promise<void> {
  if (process.env.TEST_BASE_URL) return;

  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'earsip-integration-'));
  const baseUrl = `http://localhost:${PORT}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: `file:${path.join(tmpDir, 'integration.db')}`,
    DATABASE_AUTH_TOKEN: '',
    STORAGE_DRIVER: 'local',
    LOCAL_STORAGE_DIR: path.join(tmpDir, 'storage'),
    ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    UPLOAD_TRANSPORT: 'multipart',
    GOOGLE_CLIENT_ID: '',
    GOOGLE_CLIENT_SECRET: '',
    GOOGLE_REDIRECT_URI: `${baseUrl}/api/integrations/gdrive/callback`,
    APP_URL: baseUrl,
    PORT: String(PORT),
  };

  run('npm', ['run', 'db:migrate'], env);
  run('npm', ['run', 'db:seed'], env);
  if (process.env.INTEGRATION_SKIP_BUILD !== '1') {
    run('npx', ['next', 'build'], env);
  }

  server = spawn('npx', ['next', 'start', '-p', String(PORT)], {
    cwd: REPO_ROOT,
    env,
    stdio: 'inherit',
    detached: true,
  });
  await waitForServer(baseUrl, 60_000);
  process.env.TEST_BASE_URL = baseUrl;
}

export async function teardown(): Promise<void> {
  if (server?.pid) {
    try {
      process.kill(-server.pid, 'SIGTERM'); // whole process group we started
    } catch {
      // already gone
    }
  }
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
}
