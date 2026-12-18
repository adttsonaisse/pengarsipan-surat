import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { createTestDb } from '../support/test-db';
import { auditLogs, departments, systemSettings, users } from '@/db/schema';

describe('sqlite schema', () => {
  let ctx: Awaited<ReturnType<typeof createTestDb>>;

  beforeAll(async () => {
    ctx = await createTestDb();
  });
  afterAll(async () => {
    await ctx.cleanup();
  });

  it('inserts and reads back department and admin user with defaults', async () => {
    const { db } = ctx;
    const [dept] = await db
      .insert(departments)
      .values({ name: 'Bagian Uji', picName: 'Tester' })
      .returning();
    expect(dept.id).toMatch(/^[0-9a-f-]{36}$/);

    await db.insert(users).values({
      fullName: 'Admin',
      email: 'admin@example.test',
      passwordHash: 'x',
      jobTitle: 'Admin',
      role: 'ADMIN',
      departmentId: dept.id,
    });
    const [user] = await db.select().from(users).where(eq(users.email, 'admin@example.test'));
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.isActive).toBe(true);
    expect(user.role).toBe('ADMIN');
  });

  it('round-trips audit log json metadata', async () => {
    const { db } = ctx;
    await db
      .insert(auditLogs)
      .values({ action: 'X', entityType: 'T', entityId: '1', metadata: { a: 1 } });
    const [row] = await db.select().from(auditLogs).where(eq(auditLogs.action, 'X'));
    expect(row.metadata).toEqual({ a: 1 });
  });

  it('rejects duplicate users.email', async () => {
    const { db } = ctx;
    await expect(
      db.insert(users).values({
        fullName: 'Dup',
        email: 'admin@example.test',
        passwordHash: 'x',
        jobTitle: 'Dup',
        role: 'STAF_TU',
      })
    ).rejects.toThrow();
  });

  it('applies system_settings defaults', async () => {
    const { db } = ctx;
    await db.insert(systemSettings).values({ id: 'default' });
    const [s] = await db.select().from(systemSettings);
    expect(s.maxUploadSizeMb).toBe(25);
    expect(s.backupTime).toBe('02:00');
    expect(s.autoBackupEnabled).toBe(true);
  });

  it('enforces foreign keys on client and transaction connections', async () => {
    const { db } = ctx;
    const fk = await db.$client.execute('PRAGMA foreign_keys');
    expect(fk.rows[0].foreign_keys).toBe(1);
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(users).values({
          fullName: 'Orphan',
          email: 'orphan@example.test',
          passwordHash: 'x',
          jobTitle: 'x',
          role: 'BAGIAN',
          departmentId: 'does-not-exist',
        });
      })
    ).rejects.toThrow();
  });
});
