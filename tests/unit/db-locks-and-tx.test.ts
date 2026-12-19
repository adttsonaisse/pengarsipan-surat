import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { createDb } from '@/db';
import { fileAssets, jobLocks, users } from '@/db/schema';
import { acquireJobLock, releaseJobLock, LOCK_TTL_MS } from '@/lib/db/locks';
import { withImmediateTx } from '@/lib/db/tx';
import { cleanupOrphanedUploads } from '@/lib/upload/cleanup-orphans';
import { createTestDb } from '../support/test-db';

let ctx: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  ctx = await createTestDb();
});
afterAll(async () => {
  await ctx.cleanup();
});

describe('job locks', () => {
  it('has a 15 minute default ttl', () => {
    expect(LOCK_TTL_MS).toBe(15 * 60_000);
  });

  it('second acquire is refused, and succeeds after release', async () => {
    const first = await acquireJobLock(ctx.db, 'backup');
    expect(typeof first).toBe('string');
    expect(await acquireJobLock(ctx.db, 'backup')).toBeNull();
    await releaseJobLock(ctx.db, 'backup', first as string);
    expect(typeof (await acquireJobLock(ctx.db, 'backup'))).toBe('string');
    await ctx.db.delete(jobLocks);
  });

  it('release with a wrong token keeps the lock held', async () => {
    const token = await acquireJobLock(ctx.db, 'backup');
    await releaseJobLock(ctx.db, 'backup', 'not-the-token');
    expect(await acquireJobLock(ctx.db, 'backup')).toBeNull();
    await releaseJobLock(ctx.db, 'backup', token as string);
  });

  it('takes over an expired lock', async () => {
    const stale = await acquireJobLock(ctx.db, 'backup', 1);
    expect(stale).not.toBeNull();
    await new Promise((r) => setTimeout(r, 5));
    const taken = await acquireJobLock(ctx.db, 'backup');
    expect(typeof taken).toBe('string');
    expect(taken).not.toBe(stale);
    await ctx.db.delete(jobLocks);
  });

  it('is shared between app instances (separate clients on one database)', async () => {
    const otherInstance = createDb(ctx.url);
    try {
      const token = await acquireJobLock(ctx.db, 'backup');
      expect(await acquireJobLock(otherInstance, 'backup')).toBeNull();
      await releaseJobLock(ctx.db, 'backup', token as string);
      expect(await acquireJobLock(otherInstance, 'backup')).not.toBeNull();
    } finally {
      otherInstance.$client.close();
      await ctx.db.delete(jobLocks);
    }
  });

  it('only one of many parallel acquires wins', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => acquireJobLock(ctx.db, 'backup'))
    );
    expect(results.filter((r) => r !== null)).toHaveLength(1);
    await ctx.db.delete(jobLocks);
  });
});

describe('withImmediateTx', () => {
  it('rolls back when fn throws', async () => {
    await expect(
      withImmediateTx(ctx.db, async (tx) => {
        await tx.insert(jobLocks).values({
          name: 'x',
          token: 't',
          acquiredAt: new Date(),
          expiresAt: new Date(),
        });
        throw new Error('boom');
      })
    ).rejects.toThrow('boom');
    expect(await ctx.db.select().from(jobLocks)).toHaveLength(0);
  });
});

describe('immediate lock semantics (pins the @libsql/client default)', () => {
  it('a read-only withImmediateTx blocks a write from another client with SQLITE_BUSY', async () => {
    // separate client with a short busy timeout so the blocked writer fails quickly
    const { createClient } = await import('@libsql/client');
    const fastClient = createClient({ url: ctx.url, timeout: 50 });
    const { drizzle } = await import('drizzle-orm/libsql');
    const writer = drizzle(fastClient);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    const holder = withImmediateTx(ctx.db, async (tx) => {
      await tx.select().from(jobLocks); // read only
      entered();
      await gate;
    });
    await inside;
    try {
      await expect(
        writer.insert(jobLocks).values({
          name: 'blocked',
          token: 't',
          acquiredAt: new Date(),
          expiresAt: new Date(),
        })
      ).rejects.toMatchObject({ cause: { code: 'SQLITE_BUSY' } });
    } finally {
      release();
      await holder;
      fastClient.close();
    }
  });
});

describe('attach vs orphan cleanup (Review Focus #4)', () => {
  it('ends either ATTACHED with file kept, or deleted with file deleted', async () => {
    const [user] = await ctx.db
      .insert(users)
      .values({
        fullName: 'U',
        email: 'u@example.test',
        passwordHash: 'x',
        jobTitle: 'j',
        role: 'ADMIN',
      })
      .returning();
    for (let i = 0; i < 10; i += 1) {
      const [asset] = await ctx.db
        .insert(fileAssets)
        .values({
          originalFilename: 'a.pdf',
          mimeType: 'application/pdf',
          originalSizeBytes: 1,
          storedSizeBytes: 1,
          storageDriver: 'LOCAL',
          storageKey: `k/${i}`,
          storagePath: `k/${i}`,
          uploadedBy: user.id,
          uploadedAt: new Date(Date.now() - 48 * 3600_000),
        })
        .returning();
      const storage = { delete: vi.fn(async () => {}) };
      await Promise.all([
        cleanupOrphanedUploads(24, { db: ctx.db, getStorage: () => storage }),
        withImmediateTx(ctx.db, async (tx) => {
          await tx.run(
            sql`UPDATE file_assets SET status='ATTACHED' WHERE id=${asset.id} AND status='PENDING'`
          );
        }),
      ]);
      const [row] = await ctx.db
        .select()
        .from(fileAssets)
        .where(eq(fileAssets.id, asset.id));
      if (row) {
        expect(row.status).toBe('ATTACHED');
        expect(storage.delete).not.toHaveBeenCalled();
      } else {
        expect(storage.delete).toHaveBeenCalledTimes(1);
      }
    }
  });
});
