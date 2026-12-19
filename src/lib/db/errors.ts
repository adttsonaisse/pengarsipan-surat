function chainMatches(
  error: unknown,
  codes: string[],
  messageFragments: string[]
): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const record = current as {
      code?: unknown;
      extendedCode?: unknown;
      message?: unknown;
      cause?: unknown;
    };
    if (
      (typeof record.code === 'string' && codes.includes(record.code)) ||
      (typeof record.extendedCode === 'string' && codes.includes(record.extendedCode)) ||
      (typeof record.message === 'string' &&
        messageFragments.some((fragment) => (record.message as string).includes(fragment)))
    ) {
      return true;
    }
    current = record.cause;
  }
  return false;
}

/** libSQL/SQLite UNIQUE or PRIMARY KEY violation, searching through drizzle's `cause` wrapping. */
export function isUniqueConstraintError(error: unknown): boolean {
  return chainMatches(
    error,
    ['SQLITE_CONSTRAINT_UNIQUE', 'SQLITE_CONSTRAINT_PRIMARYKEY'],
    ['UNIQUE constraint failed', 'PRIMARY KEY constraint failed']
  );
}

/** libSQL/SQLite FOREIGN KEY violation, searching through drizzle's `cause` wrapping. */
export function isForeignKeyConstraintError(error: unknown): boolean {
  return chainMatches(
    error,
    ['SQLITE_CONSTRAINT_FOREIGNKEY'],
    ['FOREIGN KEY constraint failed']
  );
}
