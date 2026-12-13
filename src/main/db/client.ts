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

/** WAL, synchronous=NORMAL, foreign keys on. Then an integrity check, then migrations. */
export function openDatabase(file: string, migrationsFolder: string): Opened {
  const sqlite = new Database(file);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("synchronous = NORMAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");
  const integrity = file === ":memory:" ? "ok" : String(sqlite.pragma("integrity_check", { simple: true }));
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder });
  return { sqlite, db, integrity };
}

/** True when the file has migrations still to apply (M2 takes a before_update backup first). */
export function hasPendingMigrations(sqlite: Database.Database, migrationsFolder: string): boolean {
  const journal = JSON.parse(readFileSync(join(migrationsFolder, "meta", "_journal.json"), "utf8")) as { entries: { when: number }[] };
  const exists = sqlite.prepare("select 1 from sqlite_master where type='table' and name='__drizzle_migrations'").get();
  if (!exists) return journal.entries.length > 0;
  const last = sqlite.prepare("select max(created_at) as at from __drizzle_migrations").get() as { at: number | null };
  return journal.entries.some((e) => e.when > (last.at ?? 0));
}
