import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { bootstrapDatabase } from '@/db/bootstrap';
import { SEED_DEPARTMENTS } from '@/db/master-data';
import { departments, users, type UserRole } from '@/db/schema';
import { createTestDb } from '../support/test-db';

const ADMIN = {
  email: 'admin@instansi.go.id',
  password: 'a-long-passphrase-1',
  fullName: 'Administrator Sistem',
};

let ctx: Awaited<ReturnType<typeof createTestDb>>;
beforeEach(async () => {
  ctx = await createTestDb();
});
afterEach(async () => {
  await ctx.cleanup();
});

async function insertUser(role: UserRole) {
  await ctx.db.insert(users).values({
    email: ADMIN.email,
    fullName: 'Existing',
    jobTitle: 'j',
    role,
    passwordHash: 'old-hash',
  });
}

describe('bootstrapDatabase', () => {
  it('creates the admin once and leaves it unchanged on a re-run', async () => {
    expect(await bootstrapDatabase(ctx.db, ADMIN)).toEqual({ adminCreated: true });
    const before = await ctx.db.select().from(users);
    expect(await bootstrapDatabase(ctx.db, ADMIN)).toEqual({ adminCreated: false });
    expect(await ctx.db.select().from(users)).toEqual(before);
  });

  it.each(['STAF_TU', 'PIMPINAN', 'BAGIAN'] as const)(
    'fails and writes nothing when the email belongs to a %s account',
    async (role) => {
      await insertUser(role);
      await expect(bootstrapDatabase(ctx.db, ADMIN)).rejects.toThrow(
        new RegExp(`${ADMIN.email} already belongs to a ${role} account`)
      );
      const [user] = await ctx.db.select().from(users);
      expect(user).toMatchObject({ role, passwordHash: 'old-hash' });
      expect(await ctx.db.select().from(departments)).toEqual([]);
    }
  );

  it('does not re-add a seeded department that was renamed only by case', async () => {
    await bootstrapDatabase(ctx.db, ADMIN);
    await ctx.db
      .update(departments)
      .set({ name: 'BAGIAN UMUM' })
      .where(eq(departments.name, 'Bagian Umum'));
    await bootstrapDatabase(ctx.db, ADMIN);
    const names = (await ctx.db.select().from(departments)).map((d) => d.name);
    expect(names).toHaveLength(SEED_DEPARTMENTS.length);
    expect(names).not.toContain('Bagian Umum');
  });
});
