import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDb } from './index';

async function main(): Promise<void> {
  const database = createDb(process.env.DATABASE_URL ?? '');
  try {
    const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
    await migrate(database, { migrationsFolder });
    console.log('[migrate] migrations applied');
  } finally {
    await database.$client.end();
  }
}

main().catch((error: unknown) => {
  console.error('[migrate] failed:', error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
