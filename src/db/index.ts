import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };

export function createDb(connectionString: string): Database {
  const trimmed = connectionString.trim();
  if (!trimmed) {
    throw new Error('DATABASE_URL is required');
  }
  const pgPool = new Pool({ connectionString: trimmed });
  return drizzle(pgPool, { schema });
}

const globalForDb = globalThis as unknown as {
  __earsipDb?: Database;
};

export function getDb(): Database {
  if (!globalForDb.__earsipDb) {
    globalForDb.__earsipDb = createDb(process.env.DATABASE_URL ?? '');
  }
  return globalForDb.__earsipDb;
}

export function getPool(): Pool {
  return getDb().$client;
}

function createLazyProxy<T extends object>(resolve: () => T): T {
  return new Proxy({} as T, {
    get(_target, prop) {
      const instance = resolve();
      const value = Reflect.get(instance, prop, instance);
      return typeof value === 'function' ? value.bind(instance) : value;
    },
    has(_target, prop) {
      return Reflect.has(resolve(), prop);
    },
    ownKeys() {
      return Reflect.ownKeys(resolve());
    },
    getOwnPropertyDescriptor(_target, prop) {
      return Reflect.getOwnPropertyDescriptor(resolve(), prop);
    },
  });
}

export const db: Database = createLazyProxy(getDb);
export const pool: Pool = createLazyProxy(getPool);
