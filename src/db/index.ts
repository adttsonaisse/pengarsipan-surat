import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { createClient, type Client } from '@libsql/client';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

export type Database = LibSQLDatabase<typeof schema> & { $client: Client };

const LOCAL_BUSY_TIMEOUT_MS = 5000;

function ensureLocalDir(url: string): void {
  const filePath = url.slice('file:'.length).split('?')[0];
  if (!filePath || filePath === ':memory:') return;
  mkdirSync(path.dirname(path.resolve(filePath)), { recursive: true });
}

export function createDb(url: string, authToken?: string): Database {
  const trimmed = url.trim();
  if (!trimmed) {
    throw new Error('DATABASE_URL is required');
  }
  const isRemote = /^(libsql|https):/i.test(trimmed);
  const token = authToken?.trim();
  if (isRemote && !token) {
    throw new Error('DATABASE_AUTH_TOKEN is required for libsql:// and https:// DATABASE_URL');
  }

  if (isRemote) {
    // Turso enforces foreign keys by default; no PRAGMAs are issued on remote connections.
    const client = createClient({ url: trimmed, authToken: token });
    return drizzle(client, { schema }) as Database;
  }

  if (trimmed.startsWith('file:')) ensureLocalDir(trimmed);
  // @libsql/client keeps a pool of connections for file: URLs and client.transaction() borrows
  // its own connection, so a one-off `PRAGMA` after creation would only reach one of them.
  // Instead `timeout` sets busy_timeout on EVERY connection the pool opens, and libsql enables
  // foreign_keys on every connection by default (verified: tx and non-tx connections both
  // report foreign_keys=1; covered by tests/unit/schema-sqlite.test.ts).
  const client = createClient({ url: trimmed, timeout: LOCAL_BUSY_TIMEOUT_MS });
  return drizzle(client, { schema }) as Database;
}

const globalForDb = globalThis as unknown as {
  __earsipDb?: Database;
};

export function getDb(): Database {
  if (!globalForDb.__earsipDb) {
    globalForDb.__earsipDb = createDb(
      process.env.DATABASE_URL ?? '',
      process.env.DATABASE_AUTH_TOKEN
    );
  }
  return globalForDb.__earsipDb;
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
