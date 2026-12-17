import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';

export type Database = NodePgDatabase & { $client: Pool };

export function createDb(connectionString: string): Database {
  if (!connectionString) {
    throw new Error('DATABASE_URL is required');
  }
  const pgPool = new Pool({ connectionString });
  return drizzle(pgPool);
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
