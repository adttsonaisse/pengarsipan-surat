import { timingSafeEqual } from 'node:crypto';

/** Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}`. Unset/empty secret rejects everything. */
export function isAuthorizedCronRequest(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return false;
  }
  const header = req.headers.get('authorization');
  if (!header) {
    return false;
  }
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(header);
  if (actual.length !== expected.length) {
    return false;
  }
  return timingSafeEqual(actual, expected);
}

export function cronUnauthorized(): Response {
  return Response.json({ error: 'Unauthorized' }, { status: 401 });
}
