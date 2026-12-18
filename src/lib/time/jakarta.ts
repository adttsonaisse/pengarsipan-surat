const DEFAULT_TZ = 'Asia/Jakarta';

function resolveTz(tz?: string): string {
  return tz || process.env.APP_TIMEZONE || DEFAULT_TZ;
}

/** Offset (ms) of `tz` from UTC at the given instant: local wall clock minus UTC. */
function tzOffsetMs(instantMs: number, tz: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instantMs));
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get('year'),
    get('month') - 1,
    get('day'),
    get('hour'),
    get('minute'),
    get('second')
  );
  return asUtc - Math.floor(instantMs / 1000) * 1000;
}

/** UTC instant at which local midnight of `year-month-day` occurs in `tz`. */
function localMidnightUtc(
  year: number,
  month: number,
  day: number,
  tz: string
): Date {
  const wall = Date.UTC(year, month - 1, day);
  let guess = wall - tzOffsetMs(wall, tz);
  // Second pass settles zones whose offset differs between the guess and the real instant (DST).
  guess = wall - tzOffsetMs(guess, tz);
  return new Date(guess);
}

/**
 * Half-open UTC range `[start, endExclusive)` covering the calendar day `date`
 * (`YYYY-MM-DD`) in `tz` (default `APP_TIMEZONE` or `Asia/Jakarta`).
 */
export function jakartaDayRangeUtc(
  date: string,
  tz?: string
): { start: Date; endExclusive: Date } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new Error(`Invalid date: ${date}`);
  }
  const zone = resolveTz(tz);
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return {
    start: localMidnightUtc(year, month, day, zone),
    endExclusive: localMidnightUtc(
      next.getUTCFullYear(),
      next.getUTCMonth() + 1,
      next.getUTCDate(),
      zone
    ),
  };
}

/** Calendar date (`YYYY-MM-DD`) of instant `d` in `tz` (default `APP_TIMEZONE` or `Asia/Jakarta`). */
export function toJakartaDateString(d: Date, tz?: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: resolveTz(tz),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

/** Storage month folder (`YYYY/MM`) of instant `d` in `tz` (default `APP_TIMEZONE` or `Asia/Jakarta`). */
export function toJakartaMonthFolder(d: Date, tz?: string): string {
  return toJakartaDateString(d, tz).slice(0, 7).replace('-', '/');
}
