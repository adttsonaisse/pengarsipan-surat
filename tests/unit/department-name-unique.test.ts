import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { departments, users } from '@/db/schema';
import { createTestDb } from '../support/test-db';

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock('@/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/db')>()),
  get db() {
    return holder.db;
  },
}));

import {
  AdminConflictError,
  createDepartment,
  updateDepartment,
} from '@/lib/admin/users-departments';
import { isUniqueConstraintError } from '@/lib/db/errors';

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let actorId: string;

beforeEach(async () => {
  ctx = await createTestDb();
  holder.db = ctx.db;
  const [actor] = await ctx.db
    .insert(users)
    .values({ fullName: 'A', email: 'a@example.test', passwordHash: 'x', jobTitle: 'j', role: 'ADMIN' })
    .returning();
  actorId = actor.id;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await ctx.cleanup();
});

/** Makes the in-transaction duplicate lookup see nothing, as it would for a racing writer. */
function blindDuplicateCheck() {
  const original = ctx.db.transaction.bind(ctx.db);
  vi.spyOn(ctx.db, 'transaction').mockImplementation((fn) =>
    original((tx) => {
      const select = tx.select.bind(tx);
      vi.spyOn(tx, 'select').mockImplementation(((fields: Record<string, unknown>) =>
        Object.keys(fields).join() === 'id'
          ? { from: () => ({ where: () => ({ limit: async () => [] }) }) }
          : select(fields as never)) as never);
      return fn(tx);
    })
  );
}

describe('department names are unique ignoring case at the database level', () => {
  it('rejects a raw insert that differs only by case', async () => {
    await ctx.db.insert(departments).values({ name: 'Bagian Umum', picName: 'p' });
    const error = await ctx.db
      .insert(departments)
      .values({ name: 'BAGIAN umum', picName: 'p' })
      .then(() => null, (e: unknown) => e);
    expect(isUniqueConstraintError(error)).toBe(true);
  });

  it('createDepartment maps the index violation to the 409 conflict', async () => {
    await ctx.db.insert(departments).values({ name: 'Bagian Umum', picName: 'p' });
    blindDuplicateCheck();
    await expect(
      createDepartment({ name: 'bagian umum', picName: 'p' }, actorId)
    ).rejects.toEqual(new AdminConflictError('Nama bagian sudah ada'));
  });

  it('updateDepartment maps the index violation to the 409 conflict', async () => {
    await ctx.db.insert(departments).values({ name: 'Bagian Umum', picName: 'p' });
    const [other] = await ctx.db
      .insert(departments)
      .values({ name: 'Bagian Lain', picName: 'p' })
      .returning();
    blindDuplicateCheck();
    await expect(
      updateDepartment(other.id, { name: 'bagian umum' }, actorId)
    ).rejects.toEqual(new AdminConflictError('Nama bagian sudah ada'));
  });

  it('still allows changing only the case of a department name', async () => {
    const [dept] = await ctx.db
      .insert(departments)
      .values({ name: 'bagian umum', picName: 'p' })
      .returning();
    const updated = await updateDepartment(dept.id, { name: 'Bagian Umum' }, actorId);
    expect(updated.name).toBe('Bagian Umum');
  });
});
