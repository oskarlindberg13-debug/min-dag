/**
 * The D1 tables used by the published site.
 *
 * They are created on the first request instead of through a migration: Freebuff
 * Sites attaches the database on deploy, and there is no migration step in that
 * path. Every statement is one line — `db.exec` splits SQL by line, so a
 * multi-line CREATE arrives at SQLite incomplete.
 *
 * - `rooms`       sync codes, for the old code-based sync (kept for import)
 * - `users`       one row per Google account
 * - `sessions`    one row per signed-in device, keyed by a hash of the cookie
 * - `user_state`  the merged state of an account, with a version for writes
 */

let schema: Promise<void> | null = null

export function ensureSchema(db: D1Database): Promise<void> {
  if (!schema) {
    schema = (async () => {
      await db
        .prepare(
          'CREATE TABLE IF NOT EXISTS rooms (' +
            'code TEXT PRIMARY KEY, state TEXT NOT NULL, ' +
            'pin_salt TEXT, pin_hash TEXT, pin_iterations INTEGER, ' +
            'updated_at INTEGER NOT NULL, last_seen INTEGER NOT NULL)',
        )
        .run()
      await db
        .prepare(
          'CREATE TABLE IF NOT EXISTS users (' +
            'id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, ' +
            'email TEXT NOT NULL, name TEXT NOT NULL, ' +
            'created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL)',
        )
        .run()
      await db
        .prepare(
          'CREATE TABLE IF NOT EXISTS sessions (' +
            'id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ' +
            'created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)',
        )
        .run()
      await db
        .prepare(
          'CREATE TABLE IF NOT EXISTS user_state (' +
            'user_id TEXT PRIMARY KEY, state TEXT NOT NULL, updated_at INTEGER NOT NULL)',
        )
        .run()
    })().catch((error: unknown) => {
      /* A failed first attempt must not poison every later request. */
      schema = null
      throw error
    })
  }
  return schema
}

export function resetSchemaCache() {
  schema = null
}
