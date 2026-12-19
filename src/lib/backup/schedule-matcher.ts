import type { BackupFrequency } from '@/db/schema';

export type AutoBackupScheduleInput = {
  enabled: boolean;
  frequency: BackupFrequency;
  backupTime: string;
  now: Date;
  lastSuccessOrRunningAt: Date | null;
};

type LocalParts = {
  dateKey: string;
  hhmm: string;
  day: number;
  weekday: string;
};

export function getAppTimezone(): string {
  return process.env.APP_TIMEZONE?.trim() || 'Asia/Jakarta';
}

function localParts(date: Date, timeZone: string): LocalParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    hhmm: `${get('hour')}:${get('minute')}`,
    day: Number(get('day')),
    weekday: get('weekday'),
  };
}

function normalizeHhmm(value: string): string {
  const [h = '', m = ''] = value.trim().split(':');
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
}

/** Wall-clock (y-m-d hh:mm) in `timeZone` -> instant. Two passes handle offset changes around DST. */
function zonedToInstant(
  y: number,
  m: number,
  d: number,
  hh: number,
  mm: number,
  timeZone: string
): Date {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  let guess = wall;
  for (let i = 0; i < 2; i++) {
    const p = localParts(new Date(guess), timeZone);
    const [py, pm, pd] = p.dateKey.split('-').map(Number);
    const [ph, pmin] = p.hhmm.split(':').map(Number);
    const shown = Date.UTC(py!, pm! - 1, pd!, ph!, pmin!);
    guess += wall - shown;
  }
  return new Date(guess);
}

/**
 * Latest scheduled occurrence <= `now`: the most recent matching local day (DAILY any, WEEKLY
 * Sunday, MONTHLY day 1) at local `backupTime`, in APP_TIMEZONE (default Asia/Jakarta).
 */
export function getLastDueInstant(
  frequency: BackupFrequency,
  backupTime: string,
  now: Date,
  timeZone: string = getAppTimezone()
): Date {
  const [hh, mm] = normalizeHhmm(backupTime).split(':').map(Number);
  const [y, m, d] = localParts(now, timeZone).dateKey.split('-').map(Number);
  // Walk back day by day (calendar math in UTC); 62 days covers the longest gap (monthly).
  for (let back = 0; back <= 62; back++) {
    const day = new Date(Date.UTC(y!, m! - 1, d! - back));
    const matches =
      frequency === 'DAILY' ||
      (frequency === 'WEEKLY' && day.getUTCDay() === 0) ||
      (frequency === 'MONTHLY' && day.getUTCDate() === 1);
    if (!matches) continue;
    const instant = zonedToInstant(
      day.getUTCFullYear(),
      day.getUTCMonth() + 1,
      day.getUTCDate(),
      hh!,
      mm!,
      timeZone
    );
    if (instant.getTime() <= now.getTime()) return instant;
  }
  return new Date(0);
}

/**
 * Pure decision ("most recent scheduled occurrence"): trigger when enabled and no successful or
 * running backup exists at/after the latest scheduled occurrence <= now. Cron may fire at any time
 * (once daily on Vercel Hobby), so a backupTime other than the cron hour still fires on the next
 * cron run after it, and one run satisfies each occurrence exactly once.
 */
export function shouldTriggerAutoBackup(
  input: AutoBackupScheduleInput
): boolean {
  if (!input.enabled) {
    return false;
  }
  const due = getLastDueInstant(input.frequency, input.backupTime, input.now);
  return (
    input.lastSuccessOrRunningAt === null ||
    input.lastSuccessOrRunningAt.getTime() < due.getTime()
  );
}
