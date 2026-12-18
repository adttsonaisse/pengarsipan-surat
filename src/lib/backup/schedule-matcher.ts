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

/**
 * Pure decision ("due since"): is an automatic backup due at `now`?
 * True when enabled, today is a matching day, local time is at or past `backupTime`, and no
 * successful/running backup exists yet on this local day. Cron may fire at any time (daily on
 * Vercel Hobby), so a run later than `backupTime` still catches up. Evaluated in APP_TIMEZONE.
 */
export function shouldTriggerAutoBackup(
  input: AutoBackupScheduleInput
): boolean {
  if (!input.enabled) {
    return false;
  }
  const tz = getAppTimezone();
  const local = localParts(input.now, tz);

  if (local.hhmm < normalizeHhmm(input.backupTime)) {
    return false;
  }
  if (input.frequency === 'WEEKLY' && local.weekday !== 'Sun') {
    return false;
  }
  if (input.frequency === 'MONTHLY' && local.day !== 1) {
    return false;
  }
  if (
    input.lastSuccessOrRunningAt &&
    localParts(input.lastSuccessOrRunningAt, tz).dateKey === local.dateKey
  ) {
    return false;
  }
  return true;
}
