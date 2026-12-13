/**
 * Opens the SQLite data file with the safety settings from brief rule 9, checks it,
 * and brings its tables up to date. No Electron imports: tests use this directly.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import * as schema from "./schema";

export type Db = BetterSQLite3Database<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

export type Opened = { sqlite: Database.Database; db: Db; integrity: string };

/** Opens the file with WAL, synchronous=NORMAL and foreign keys on, and runs the integrity check. No migrations. */
export function openRaw(file: string): Opened {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const integrity = file === ":memory:" ? "ok" : String(sqlite.pragma("integrity_check", { simple: true }));
  return { sqlite, db: drizzle(sqlite, { schema }), integrity };
}

export const runMigrations = (db: Db, migrationsFolder: string) => migrate(db, { migrationsFolder });

/** Open + migrate in one step (tests, and new files with nothing to back up). */
export function openDatabase(file: string, migrationsFolder: string): Opened {
  const o = openRaw(file);
  runMigrations(o.db, migrationsFolder);
  return o;
}

type Journal = { entries: { tag: string; when: number }[] };
const readJournal = (migrationsFolder: string) => JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")) as Journal;

/** The newest migration this app knows (its "created_at" stamp). */
export const latestKnownMigration = (migrationsFolder: string) => Math.max(0, ...readJournal(migrationsFolder).entries.map((e) => e.when));

/** The newest migration applied to an open file, or 0 when it has none. */
export function appliedMigration(sqlite: Database.Database): number {
  const exists = sqlite.prepare("select 1 from sqlite_master where type='table' and name='__drizzle_migrations'").get();
  if (!exists) return 0;
  const last = sqlite.prepare("select max(created_at) as at from __drizzle_migrations").get() as { at: number | null };
  return Number(last.at ?? 0);
}

/** True when the file has migrations still to apply (a before_update backup is taken first). */
export function hasPendingMigrations(sqlite: Database.Database, migrationsFolder: string): boolean {
  const applied = appliedMigration(sqlite);
  return readJournal(migrationsFolder).entries.some((e) => e.when > applied);
}

/** True when the file has real data (a settings row): an empty new file needs no backup. */
export function hasData(sqlite: Database.Database): boolean {
  const t = sqlite.prepare("select 1 from sqlite_master where type='table' and name='settings'").get();
  return !!t && !!sqlite.prepare("select 1 from settings limit 1").get();
}
