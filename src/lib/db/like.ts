import { sql, type SQL } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';

/** Case-insensitive (ASCII) LIKE for SQLite; `pattern` uses `\` as its escape character. */
export function likeInsensitive(column: AnyColumn | SQL, pattern: string): SQL {
  return sql`lower(${column}) LIKE lower(${pattern}) ESCAPE '\\'`;
}
