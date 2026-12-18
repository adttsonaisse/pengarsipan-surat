import type { Database } from '@/db';

export type DbTx = Parameters<Parameters<Database['transaction']>[0]>[0];

// The native `file:` driver is synchronous: a second connection waiting on SQLite's busy
// handler blocks the event loop, so the transaction holding the lock (which is awaiting
// something) could never finish. Local file databases therefore serialise write
// transactions per process with a queue; remote Turso serialises them server-side.
const queues = new WeakMap<object, Promise<unknown>>();

/**
 * Runs `fn` in a SQLite `BEGIN IMMEDIATE` transaction. The write lock is taken up front, so
 * read-then-write sequences cannot interleave with other writers (replaces Postgres `FOR UPDATE`).
 * Do not nest calls: a nested call on a local file database would wait on its own parent.
 */
export function withImmediateTx<T>(
  db: Database,
  fn: (tx: DbTx) => Promise<T>
): Promise<T> {
  const run = () => db.transaction(fn, { behavior: 'immediate' });
  if (db.$client?.protocol !== 'file') return run();

  const previous = queues.get(db.$client) ?? Promise.resolve();
  const result = previous.then(run, run);
  queues.set(
    db.$client,
    result.catch(() => undefined)
  );
  return result;
}
