import cron, { type ScheduledTask } from 'node-cron';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { getPool } from '@/db';
import { runAutoBackupTick } from '@/lib/backup/auto-backup-tick';
import { getAppTimezone } from '@/lib/backup/schedule-matcher';
import { cleanupOrphanedUploads } from '@/lib/upload/cleanup-orphans';

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }
  const envPath = path.resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    return;
  }
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

function main(): void {
  loadEnvIfNeeded();
  const timezone = getAppTimezone();
  let tickRunning = false;

  const backupTask: ScheduledTask = cron.schedule('* * * * *', async () => {
    if (tickRunning) {
      return;
    }
    tickRunning = true;
    try {
      const started = await runAutoBackupTick(new Date());
      if (started) {
        console.log('[scheduler] automatic backup finished');
      }
    } catch (error) {
      console.error(
        '[scheduler] backup tick failed',
        error instanceof Error ? error.message : error
      );
    } finally {
      tickRunning = false;
    }
  });

  const cleanupTask: ScheduledTask = cron.schedule(
    '0 3 * * *',
    async () => {
      try {
        const { deletedCount } = await cleanupOrphanedUploads(24);
        console.log(`[scheduler] orphan cleanup removed ${deletedCount} file(s)`);
      } catch (error) {
        console.error(
          '[scheduler] orphan cleanup failed',
          error instanceof Error ? error.message : error
        );
      }
    },
    { timezone }
  );

  console.log(`[scheduler] started (timezone ${timezone})`);

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[scheduler] ${signal} received, shutting down`);
    try {
      await backupTask.stop();
      await cleanupTask.stop();
      await getPool().end();
    } catch (error) {
      console.error(
        '[scheduler] error during shutdown',
        error instanceof Error ? error.message : error
      );
    }
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main();
