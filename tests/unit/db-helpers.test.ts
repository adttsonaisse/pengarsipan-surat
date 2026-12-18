import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { departments, letterCategories, users } from '@/db/schema';
import { isForeignKeyConstraintError, isUniqueConstraintError } from '@/lib/db/errors';
import { likeInsensitive } from '@/lib/db/like';
import { createTestDb } from '../support/test-db';

let ctx: Awaited<ReturnType<typeof createTestDb>>;
beforeAll(async () => {
  ctx = await createTestDb();
});
afterAll(async () => {
  await ctx.cleanup();
});

async function capture(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected rejection');
}

describe('libSQL constraint error detection', () => {
  it('recognises unique violations (through drizzle cause wrapping)', async () => {
    await ctx.db.insert(departments).values({ name: 'Dup', picName: 'p' });
    const error = await capture(() =>
      ctx.db.insert(departments).values({ name: 'Dup', picName: 'p' })
    );
    expect(isUniqueConstraintError(error)).toBe(true);
    expect(isForeignKeyConstraintError(error)).toBe(false);
  });

  it('recognises foreign key violations', async () => {
    const error = await capture(() =>
      ctx.db.insert(users).values({
        fullName: 'a',
        email: 'fk@example.test',
        passwordHash: 'x',
        jobTitle: 'j',
        role: 'BAGIAN',
        departmentId: 'does-not-exist',
      })
    );
    expect(isForeignKeyConstraintError(error)).toBe(true);
    expect(isUniqueConstraintError(error)).toBe(false);
  });

  it('recognises plain code shapes and ignores unrelated errors', () => {
    expect(isUniqueConstraintError({ cause: { code: 'SQLITE_CONSTRAINT_UNIQUE' } })).toBe(true);
    expect(isForeignKeyConstraintError({ code: 'SQLITE_CONSTRAINT_FOREIGNKEY' })).toBe(true);
    expect(isUniqueConstraintError(new Error('boom'))).toBe(false);
    expect(isUniqueConstraintError(null)).toBe(false);
  });
});

describe('likeInsensitive', () => {
  it('matches case-insensitively and honours escaped wildcards', async () => {
    for (const label of ['Surat Edaran 100%', 'surat edaran 1000', 'other']) {
      await ctx.db.insert(letterCategories).values({
        name: label,
        normalizedName: label.toLowerCase(),
      });
    }
    const find = async (pattern: string) =>
      (
        await ctx.db
          .select({ label: letterCategories.name })
          .from(letterCategories)
          .where(likeInsensitive(letterCategories.name, pattern))
      )
        .map((r) => r.label)
        .sort();

    expect(await find('%SURAT%')).toEqual(['Surat Edaran 100%', 'surat edaran 1000']);
    expect(await find('%100\\%%')).toEqual(['Surat Edaran 100%']);
    expect(await find('%100_%')).toEqual(['Surat Edaran 100%', 'surat edaran 1000']);
    expect(await find('%100\\_%')).toEqual([]);
  });
});

describe('ported raw SQL fragments', () => {
  it('CAST(count(...) AS INTEGER) yields a JS number', async () => {
    const [row] = await ctx.db
      .select({ count: sql<number>`CAST(count(distinct ${departments.id}) AS INTEGER)` })
      .from(departments);
    expect(typeof row.count).toBe('number');
    expect(row.count).toBeGreaterThan(0);
  });

  it('lower(trim(...)) compares trimmed case-insensitive values', async () => {
    await ctx.db.insert(departments).values({ name: '  Padded Name ', picName: 'p' });
    const rows = await ctx.db
      .select({ id: departments.id })
      .from(departments)
      .where(sql`lower(trim(${departments.name})) = ${'padded name'}`);
    expect(rows).toHaveLength(1);
  });
});
