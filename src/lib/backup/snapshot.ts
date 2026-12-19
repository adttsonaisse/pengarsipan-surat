import { gunzip, gzip } from 'node:zlib';
import { promisify } from 'node:util';
import { getTableName, is, sql, type SQL } from 'drizzle-orm';
import {
  getTableConfig,
  SQLiteTable,
  type AnySQLiteColumn,
} from 'drizzle-orm/sqlite-core';
import type { Database } from '@/db';
import * as schema from '@/db/schema';
import { withImmediateTx, type DbTx } from '@/lib/db/tx';
import { BackupValidationError } from './errors';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export const SNAPSHOT_FORMAT = 'earsip-snapshot';
export const SNAPSHOT_VERSION = 1;

/** Tables that are never part of a snapshot: runtime state, not data. */
const EXCLUDED_TABLES = new Set(['job_locks', 'sessions']);

const INVALID_FORMAT_MESSAGE = 'Format file backup tidak valid';
const MAX_ROWS_PER_INSERT = 100;
const MAX_VARIABLES_PER_INSERT = 900;

type RawRow = Record<string, unknown>;

type TableInfo = {
  name: string;
  table: SQLiteTable;
  columns: AnySQLiteColumn[];
  dependsOn: string[];
};

function describeTable(table: SQLiteTable): TableInfo {
  const config = getTableConfig(table);
  const dependsOn = new Set<string>();
  for (const fk of config.foreignKeys) {
    dependsOn.add(getTableName(fk.reference().foreignTable));
  }
  return {
    name: config.name,
    table,
    columns: config.columns,
    dependsOn: [...dependsOn],
  };
}

/**
 * Orders tables so every table comes after the tables it references (parents first).
 * Insert follows this order and delete follows the reverse, so foreign keys hold at every
 * statement and no deferred-constraint tricks are needed. A cycle (or self-reference) in the
 * schema makes this throw, which tests/unit/backup-snapshot.test.ts pins so a future schema
 * change fails loudly instead of silently breaking restore.
 *
 * Derived order for the current schema (stable DFS over schema export order): departments,
 * users, file_assets, letter_categories, letters, document_types, other_documents,
 * dispositions, disposition_recipients, notifications, backup_jobs, system_settings,
 * audit_logs. `sessions` is excluded from snapshots and handled separately on restore.
 */
export function resolveTableOrder(
  tables: TableInfo[] = collectTables(true)
): TableInfo[] {
  const byName = new Map(tables.map((t) => [t.name, t]));
  const ordered: TableInfo[] = [];
  const state = new Map<string, 'visiting' | 'done'>();

  const visit = (info: TableInfo) => {
    const current = state.get(info.name);
    if (current === 'done') return;
    if (current === 'visiting') {
      throw new Error(
        `Siklus foreign key terdeteksi pada tabel ${info.name}; urutan restore tidak dapat ditentukan`
      );
    }
    state.set(info.name, 'visiting');
    for (const dep of info.dependsOn) {
      const parent = byName.get(dep);
      if (parent) visit(parent);
    }
    state.set(info.name, 'done');
    ordered.push(info);
  };

  for (const info of tables) visit(info);
  return ordered;
}

function collectTables(includeSessions: boolean): TableInfo[] {
  const infos: TableInfo[] = [];
  for (const value of Object.values(schema)) {
    if (!is(value, SQLiteTable)) continue;
    const info = describeTable(value);
    if (info.name === 'job_locks') continue;
    if (info.name === 'sessions' && !includeSessions) continue;
    infos.push(info);
  }
  return infos;
}

function snapshotTables(): TableInfo[] {
  return resolveTableOrder(collectTables(true)).filter(
    (t) => !EXCLUDED_TABLES.has(t.name)
  );
}

function columnList(info: TableInfo): SQL {
  return sql.join(
    info.columns.map((c) => sql.identifier(c.name)),
    sql`, `
  );
}

async function readRawRows(tx: DbTx, info: TableInfo): Promise<RawRow[]> {
  // Raw column values (ints for dates/booleans, text for json) so a round trip is exact.
  const rows = await tx.all<RawRow>(
    sql`SELECT ${columnList(info)} FROM ${sql.identifier(info.name)} ORDER BY rowid`
  );
  return rows.map((row) => {
    const out: RawRow = {};
    for (const col of info.columns) out[col.name] = row[col.name] ?? null;
    return out;
  });
}

async function insertRawRows(
  tx: DbTx,
  info: TableInfo,
  rows: RawRow[]
): Promise<void> {
  if (rows.length === 0) return;
  const perStatement = Math.max(
    1,
    Math.min(
      MAX_ROWS_PER_INSERT,
      Math.floor(MAX_VARIABLES_PER_INSERT / info.columns.length)
    )
  );
  for (let i = 0; i < rows.length; i += perStatement) {
    const chunk = rows.slice(i, i + perStatement);
    const values = sql.join(
      chunk.map(
        (row) =>
          sql`(${sql.join(
            info.columns.map((c) => sql`${row[c.name] ?? null}`),
            sql`, `
          )})`
      ),
      sql`, `
    );
    await tx.run(
      sql`INSERT INTO ${sql.identifier(info.name)} (${columnList(info)}) VALUES ${values}`
    );
  }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * Reads every table in one consistent snapshot. Remote libSQL uses a read transaction so a
 * backup never blocks writers. A local `file:` database keeps the serialised write-queue path:
 * the native driver is synchronous, so a reader holding a lock while writers wait on the busy
 * handler would block the event loop.
 */
async function readAllTables(
  db: Database,
  tables: TableInfo[]
): Promise<Record<string, RawRow[]>> {
  if (db.$client.protocol === 'file') {
    return withImmediateTx(db, async (tx) => {
      const result: Record<string, RawRow[]> = {};
      for (const info of tables) result[info.name] = await readRawRows(tx, info);
      return result;
    });
  }
  const tx = await db.$client.transaction('read');
  try {
    const result: Record<string, RawRow[]> = {};
    for (const info of tables) {
      const cols = info.columns.map((c) => quoteIdent(c.name)).join(', ');
      const rs = await tx.execute(
        `SELECT ${cols} FROM ${quoteIdent(info.name)} ORDER BY rowid`
      );
      result[info.name] = rs.rows.map((row) => {
        const out: RawRow = {};
        for (const col of info.columns) {
          const v = (row as unknown as Record<string, unknown>)[col.name];
          out[col.name] = v ?? null;
        }
        return out;
      });
    }
    return result;
  } finally {
    tx.close();
  }
}

/**
 * Serialises every data table into a gzip JSON snapshot. Values are the raw stored SQLite
 * values (timestamps as epoch milliseconds, booleans as 0/1, json columns as their JSON text),
 * so restoring them reproduces the database exactly. Read inside one transaction so the
 * snapshot is consistent across tables.
 */
export async function createSnapshot(db: Database): Promise<Buffer> {
  const tables = snapshotTables();
  const data = await readAllTables(db, tables);
  const payload = {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    createdAt: new Date().toISOString(),
    tables: data,
  };
  return gzipAsync(Buffer.from(JSON.stringify(payload), 'utf8'));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function parseSnapshot(
  buffer: Buffer
): Promise<Record<string, RawRow[]>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse((await gunzipAsync(buffer)).toString('utf8'));
  } catch {
    throw new BackupValidationError(INVALID_FORMAT_MESSAGE);
  }
  if (
    !isPlainObject(parsed) ||
    parsed.format !== SNAPSHOT_FORMAT ||
    parsed.version !== SNAPSHOT_VERSION ||
    !isPlainObject(parsed.tables)
  ) {
    throw new BackupValidationError(INVALID_FORMAT_MESSAGE);
  }
  return parsed.tables as Record<string, RawRow[]>;
}

function validateTables(
  tables: Record<string, RawRow[]>,
  infos: TableInfo[]
): void {
  const known = new Set(infos.map((i) => i.name));
  for (const name of Object.keys(tables)) {
    if (!known.has(name)) {
      throw new BackupValidationError(
        `Tabel "${name}" tidak dikenal di file backup`
      );
    }
  }

  for (const info of infos) {
    const rows = tables[info.name];
    if (!Array.isArray(rows)) {
      throw new BackupValidationError(
        `Tabel "${info.name}" tidak ditemukan di file backup`
      );
    }
    const columnNames = new Set(info.columns.map((c) => c.name));
    rows.forEach((row, index) => {
      const where = `tabel "${info.name}" baris ${index + 1}`;
      if (!isPlainObject(row)) {
        throw new BackupValidationError(`Data tidak valid pada ${where}`);
      }
      for (const key of Object.keys(row)) {
        if (!columnNames.has(key)) {
          throw new BackupValidationError(
            `Kolom "${key}" tidak dikenal pada ${where}`
          );
        }
      }
      for (const col of info.columns) {
        const value = row[col.name];
        if (value === undefined) {
          throw new BackupValidationError(
            `Kolom "${col.name}" tidak ada pada ${where}`
          );
        }
        if (value === null) {
          if (col.notNull) {
            throw new BackupValidationError(
              `Kolom "${col.name}" tidak boleh kosong pada ${where}`
            );
          }
          continue;
        }
        const expectsNumber =
          col.dataType === 'number' ||
          col.dataType === 'boolean' ||
          col.dataType === 'date';
        if (expectsNumber) {
          if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new BackupValidationError(
              `Kolom "${col.name}" harus berupa angka pada ${where}`
            );
          }
          if (col.dataType !== 'number' && !Number.isInteger(value)) {
            throw new BackupValidationError(
              `Kolom "${col.name}" tidak valid pada ${where}`
            );
          }
          if (col.dataType === 'boolean' && value !== 0 && value !== 1) {
            throw new BackupValidationError(
              `Kolom "${col.name}" tidak valid pada ${where}`
            );
          }
        } else if (typeof value !== 'string') {
          throw new BackupValidationError(
            `Kolom "${col.name}" harus berupa teks pada ${where}`
          );
        } else if (col.dataType === 'json') {
          try {
            JSON.parse(value);
          } catch {
            throw new BackupValidationError(
              `Kolom "${col.name}" bukan JSON valid pada ${where}`
            );
          }
        }
        const allowed = (col as { enumValues?: readonly string[] }).enumValues;
        if (allowed && allowed.length > 0 && !allowed.includes(value as string)) {
          throw new BackupValidationError(
            `Nilai "${String(value)}" tidak valid untuk kolom "${col.name}" pada ${where}`
          );
        }
      }
    });
  }
}

/**
 * Replaces all snapshot tables with the snapshot contents inside ONE write transaction: any
 * failure rolls everything back and leaves the database untouched. The snapshot is fully
 * validated (format, version, table/column shape, enum values) before the transaction starts.
 *
 * Delete runs children-first and insert parents-first (see resolveTableOrder), so no
 * constraint is ever violated mid-way and no `PRAGMA defer_foreign_keys` is required. Dangling
 * references that survive validation are still caught by SQLite's FK checks and roll back.
 * ASSUMPTION to smoke-test on deploy: an interactive transaction over Hrana on remote Turso
 * behaves like the local file transaction (atomic multi-statement rollback, FKs enforced).
 *
 * `sessions` are excluded from snapshots and are cleared explicitly first. Sessions of
 * users that still exist after the restore are then re-inserted so the admin running the
 * restore (and everyone else) stays signed in.
 */
export async function restoreSnapshot(
  db: Database,
  snapshot: Buffer
): Promise<void> {
  const tables = await parseSnapshot(snapshot);
  const ordered = snapshotTables();
  validateTables(tables, ordered);

  const sessionsInfo = collectTables(true).find((t) => t.name === 'sessions')!;

  await withImmediateTx(db, async (tx) => {
    const keptSessions = await readRawRows(tx, sessionsInfo);

    // Do not rely on the users -> sessions FK cascade (a connection without foreign_keys
    // enforcement would otherwise hit PK conflicts when kept sessions are re-inserted).
    await tx.run(sql`DELETE FROM sessions`);
    for (const info of [...ordered].reverse()) {
      await tx.run(sql`DELETE FROM ${sql.identifier(info.name)}`);
    }
    for (const info of ordered) {
      await insertRawRows(tx, info, tables[info.name]);
    }

    const userIds = new Set(tables.users.map((u) => u.id));
    await insertRawRows(
      tx,
      sessionsInfo,
      keptSessions.filter((s) => userIds.has(s.user_id))
    );
  });
}
