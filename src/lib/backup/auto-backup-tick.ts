import { and, desc, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import { backupJobs, systemSettings, type BackupFrequency } from '@/db/schema';
import { runBackupJob } from './engine';
import { shouldTriggerAutoBackup } from './schedule-matcher';

export type AutoBackupTickDeps = {
  loadSettings?: () => Promise<{
    enabled: boolean;
    frequency: BackupFrequency;
    backupTime: string;
  } | null>;
  loadLastOtomatisStartedAt?: () => Promise<Date | null>;
  runBackup?: () => Promise<unknown>;
};

/** One scheduler tick: load settings + last run, decide, run. Returns whether a backup was started. */
export async function runAutoBackupTick(
  now: Date = new Date(),
  deps: AutoBackupTickDeps = {}
): Promise<boolean> {
  const loadSettings =
    deps.loadSettings ??
    (async () => {
      const [row] = await db
        .select({
          enabled: systemSettings.autoBackupEnabled,
          frequency: systemSettings.backupFrequency,
          backupTime: systemSettings.backupTime,
        })
        .from(systemSettings)
        .where(eq(systemSettings.id, 'default'))
        .limit(1);
      return row ?? null;
    });
  const loadLast =
    deps.loadLastOtomatisStartedAt ??
    (async () => {
      const [row] = await db
        .select({ startedAt: backupJobs.startedAt })
        .from(backupJobs)
        .where(
          and(
            eq(backupJobs.triggerType, 'OTOMATIS'),
            inArray(backupJobs.status, ['BERHASIL', 'BERJALAN'])
          )
        )
        .orderBy(desc(backupJobs.startedAt))
        .limit(1);
      return row?.startedAt ?? null;
    });
  const run =
    deps.runBackup ?? (() => runBackupJob({ triggerType: 'OTOMATIS' }));

  const settings = await loadSettings();
  if (!settings) {
    return false;
  }
  const last = await loadLast();
  if (
    !shouldTriggerAutoBackup({
      ...settings,
      now,
      lastSuccessOrRunningAt: last,
    })
  ) {
    return false;
  }
  await run();
  return true;
}
