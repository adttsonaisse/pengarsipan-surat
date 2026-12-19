import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { createDb, type Database } from '@/db/index';

export async function createTestDb(): Promise<{
  db: Database;
  url: string;
  cleanup: () => Promise<void>;
}> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'earsip-test-'));
  const url = `file:${path.join(dir, 'test.db')}`;
  const db = createDb(url);
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') });
  return {
    db,
    url,
    cleanup: async () => {
      db.$client.close();
      await rm(dir, { recursive: true, force: true });
    },
  };
}
