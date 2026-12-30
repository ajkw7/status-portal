import { mkdirSync } from "node:fs";
import path from "node:path";
import { createClient, type Client, type ResultSet } from "@libsql/client";
import { inArray, sql } from "drizzle-orm";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";
import type { BaseSQLiteDatabase } from "drizzle-orm/sqlite-core";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { verifyPassword } from "@/lib/password";
import * as schema from "./schema";

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('admin','operator')),
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS components (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    group_name TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('operational','degraded_performance','partial_outage','major_outage','maintenance')),
    display_order INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS incidents (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('investigating','identified','monitoring','resolved')),
    severity TEXT NOT NULL CHECK(severity IN ('minor','major','critical','maintenance')),
    impact_summary TEXT NOT NULL,
    created_by_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    resolved_at INTEGER
  )`,
  `CREATE TABLE IF NOT EXISTS incident_components (
    incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    PRIMARY KEY (incident_id, component_id)
  )`,
  `CREATE TABLE IF NOT EXISTS incident_updates (
    id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('investigating','identified','monitoring','resolved')),
    message TEXT NOT NULL,
    created_by_id TEXT NOT NULL REFERENCES users(id),
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS postmortems (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    incident_id TEXT NOT NULL UNIQUE REFERENCES incidents(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    root_cause TEXT NOT NULL,
    impact_details TEXT NOT NULL,
    action_items_json TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0,
    published_at INTEGER,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS daily_uptime (
    id TEXT PRIMARY KEY,
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('operational','degraded_performance','partial_outage','major_outage','maintenance')),
    uptime_pct REAL NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS daily_uptime_component_day_idx ON daily_uptime(component_id, day)`,
  `CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    actor_id TEXT NOT NULL REFERENCES users(id),
    actor_email TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS known_devices (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  )`,
  // Failed sign-ins of the last minutes. The keys are hashed, see login-limiter.ts.
  `CREATE TABLE IF NOT EXISTS login_attempts (
    attempt_id TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    attempted_at INTEGER NOT NULL,
    PRIMARY KEY (attempt_id, key_hash)
  )`,
  `CREATE INDEX IF NOT EXISTS login_attempts_key_idx ON login_attempts(key_hash, attempted_at)`,
  `CREATE INDEX IF NOT EXISTS login_attempts_time_idx ON login_attempts(attempted_at)`,
  // One row per component status change; the public uptime history is derived
  // from it. Filled by triggers so that no writer can forget to record a change.
  `CREATE TABLE IF NOT EXISTS component_status_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    component_id TEXT NOT NULL REFERENCES components(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK(status IN ('operational','degraded_performance','partial_outage','major_outage','maintenance')),
    started_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS component_status_events_started_idx ON component_status_events(component_id, started_at)`,
  `CREATE TRIGGER IF NOT EXISTS components_status_insert AFTER INSERT ON components
  BEGIN
    INSERT INTO component_status_events (component_id, status, started_at)
    VALUES (NEW.id, NEW.status, NEW.updated_at);
  END`,
  `CREATE TRIGGER IF NOT EXISTS components_status_update AFTER UPDATE OF status ON components
  WHEN NEW.status <> OLD.status
  BEGIN
    INSERT INTO component_status_events (component_id, status, started_at)
    VALUES (NEW.id, NEW.status, CASE
      WHEN NEW.updated_at > OLD.updated_at THEN NEW.updated_at
      ELSE CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)
    END);
  END`,
  // Databases from before the events table: the current status is known to hold
  // since updated_at. Start after the last stored daily_uptime row, so that all
  // of those rows stay in effect as history.
  `INSERT INTO component_status_events (component_id, status, started_at)
  SELECT c.id, c.status, MIN(
    CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER),
    MAX(c.updated_at, COALESCE((
      SELECT (CAST(strftime('%s', MAX(d.day)) AS INTEGER) + 86400) * 1000
      FROM daily_uptime d WHERE d.component_id = c.id
    ), 0))
  )
  FROM components c
  WHERE NOT EXISTS (
    SELECT 1 FROM component_status_events e WHERE e.component_id = c.id
  )`,
];

type DbInstance = LibSQLDatabase<typeof schema>;

/** Either the shared database or an open transaction. */
export type DbExecutor = BaseSQLiteDatabase<"async", ResultSet, typeof schema>;

interface CachedState {
  url: string;
  client: Client;
  db: DbInstance;
  /** Connection used only for write transactions (local files). */
  writer: Client;
  writerDb: DbInstance;
  /** Settles when the last queued write transaction has finished. */
  writeQueue: Promise<unknown>;
  schemaReady: Promise<void> | null;
}

const globalForDb = globalThis as unknown as {
  __statusPortalDb?: CachedState;
};

function resolveDatabaseUrl(): string {
  return process.env.DATABASE_URL ?? "file:./data/status-portal.db";
}

function ensureLocalParentDir(url: string): void {
  if (!url.startsWith("file:")) {
    return;
  }
  const rawPath = url.slice("file:".length);
  if (rawPath === ":memory:" || rawPath.length === 0) {
    return;
  }
  const resolved = path.resolve(process.cwd(), rawPath);
  mkdirSync(path.dirname(resolved), { recursive: true });
}

function getOrCreateState(): CachedState {
  const url = resolveDatabaseUrl();
  if (globalForDb.__statusPortalDb && globalForDb.__statusPortalDb.url === url) {
    return globalForDb.__statusPortalDb;
  }
  ensureLocalParentDir(url);
  const client = createClient({ url });
  const db = drizzle(client, { schema });
  // An in-memory database exists only on its own connection.
  const ownWriter = client.protocol === "file" && !url.includes(":memory:");
  const writer = ownWriter ? createClient({ url }) : client;
  const state: CachedState = {
    url,
    client,
    db,
    writer,
    writerDb: ownWriter ? drizzle(writer, { schema }) : db,
    writeQueue: Promise.resolve(),
    schemaReady: null,
  };
  globalForDb.__statusPortalDb = state;
  return state;
}

function discardState(state: CachedState): void {
  if (globalForDb.__statusPortalDb === state) {
    globalForDb.__statusPortalDb = undefined;
  }
  state.client.close();
  if (state.writer !== state.client) {
    state.writer.close();
  }
}

async function runTransaction<T>(
  state: CachedState,
  fn: (tx: DbExecutor) => Promise<T>
): Promise<T> {
  if (state.client.protocol !== "file") {
    return state.db.transaction(fn);
  }
  // Not client.transaction(): for local files that hands its connection over
  // and continues on a new one without our PRAGMAs, so busy_timeout is lost.
  await state.writer.execute("BEGIN IMMEDIATE");
  try {
    const result = await fn(state.writerDb);
    await state.writer.execute("COMMIT");
    return result;
  } catch (err) {
    await state.writer.execute("ROLLBACK").catch(() => undefined);
    throw err;
  }
}

/**
 * Local SQLite calls are synchronous, so waiting for a lock held by another
 * request of this process would block the very request that has to release it.
 * Transactions therefore queue here instead of in SQLite.
 */
function enqueueTransaction<T>(
  state: CachedState,
  fn: (tx: DbExecutor) => Promise<T>
): Promise<T> {
  const run = state.writeQueue.then(() => runTransaction(state, fn));
  state.writeQueue = run.catch(() => undefined);
  return run;
}

async function warnAboutDemoAccounts(db: DbInstance): Promise<void> {
  const rows = await db
    .select({ email: schema.users.email, passwordHash: schema.users.passwordHash })
    .from(schema.users)
    .where(inArray(schema.users.email, DEMO_ACCOUNTS.map((a) => a.email)));
  for (const row of rows) {
    const demo = DEMO_ACCOUNTS.find((a) => a.email === row.email);
    if (demo && (await verifyPassword(demo.password, row.passwordHash))) {
      console.warn(
        `[status-portal] SECURITY: the demo account ${row.email} still has its publicly known password. ` +
          `Change it with: npm run user:set -- --email ${row.email}`
      );
    }
  }
}

async function prepareDatabase(state: CachedState): Promise<void> {
  for (const client of new Set([state.client, state.writer])) {
    await client.execute("PRAGMA foreign_keys = ON;");
    await client.execute("PRAGMA busy_timeout = 5000;");
  }
  await enqueueTransaction(state, async (tx) => {
    for (const stmt of SCHEMA_STATEMENTS) {
      await tx.run(sql.raw(stmt));
    }
  });
  if (process.env.NODE_ENV === "production") {
    void warnAboutDemoAccounts(state.db).catch(() => undefined);
  }
}

export async function ensureSchema(): Promise<void> {
  const state = getOrCreateState();
  // Do not keep a failure: the next request must be able to try again.
  state.schemaReady ??= prepareDatabase(state).catch((err) => {
    discardState(state);
    throw err;
  });
  return state.schemaReady;
}

/** For reads. Writes go through withTransaction. */
export async function getDb(): Promise<DbInstance> {
  await ensureSchema();
  return getOrCreateState().db;
}

/**
 * Runs all of `fn` in one write transaction. Use only `tx` for queries inside,
 * and do not nest calls: the inner one would wait for the outer one.
 */
export async function withTransaction<T>(
  fn: (tx: DbExecutor) => Promise<T>
): Promise<T> {
  await ensureSchema();
  return enqueueTransaction(getOrCreateState(), fn);
}

export function closeDb(): void {
  if (globalForDb.__statusPortalDb) {
    discardState(globalForDb.__statusPortalDb);
  }
}
