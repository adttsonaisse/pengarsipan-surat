import { access, mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fileAssets, users } from '@/db/schema';
import { createTestDb } from '../support/test-db';

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db')>()),
  get db() {
    return holder.db;
  },
}));

import { cleanupOrphanedUploads } from '@/lib/upload/cleanup-orphans';
import { ingestUpload } from '@/lib/upload/ingest';

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let storageDir: string;

beforeEach(async () => {
  ctx = await createTestDb();
  holder.db = ctx.db;
  storageDir = await mkdtemp(path.join(os.tmpdir(), 'earsip-storage-'));
  vi.stubEnv('STORAGE_DRIVER', 'local');
  vi.stubEnv('LOCAL_STORAGE_DIR', storageDir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await ctx.cleanup();
  await rm(storageDir, { recursive: true, force: true });
});

// Pressing Batal only aborts the browser's fetch; the server may still finish the ingest.
it('the cleanup cron removes an upload that finished after the user cancelled', async () => {
  const [user] = await ctx.db
    .insert(users)
    .values({ fullName: 'U', email: 'u@example.test', passwordHash: 'x', jobTitle: 'j', role: 'STAF_TU' })
    .returning();
  const result = await ingestUpload({
    buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]),
    originalFilename: 'batal.jpg',
    declaredMime: 'image/jpeg',
    actorUserId: user.id,
  });
  expect(result.ok).toBe(true);
  const [asset] = await ctx.db.select().from(fileAssets);
  expect(asset.status).toBe('PENDING');
  const stored = path.join(storageDir, asset.storageKey);
  await access(stored);

  expect(await cleanupOrphanedUploads(24)).toEqual({ deletedCount: 0 });

  const nextDay = () => new Date(Date.now() + 25 * 3600_000);
  expect(await cleanupOrphanedUploads(24, { now: nextDay })).toEqual({ deletedCount: 1 });
  expect(await ctx.db.select().from(fileAssets)).toEqual([]);
  await expect(access(stored)).rejects.toThrow();
});
