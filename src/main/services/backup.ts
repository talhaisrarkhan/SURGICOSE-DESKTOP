/**
 * Backups (brief §6.13). The shop PC holds the only copy of the data, so this must be
 * boring and safe:
 *  - Always SQLite's online backup API (`sqlite.backup`), never a copy of the live file.
 *  - Written as "<name>.part" first and renamed when complete, so a power cut never
 *    leaves a half file that looks like a backup.
 *  - The finished backup (a closed file) is then copied to the optional second folder.
 *  - Only automatic backups are pruned: the newest 30 per folder are kept.
 * No Electron imports: the runner in src/main/backup-runner.ts supplies folders and timing.
 */
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import Database from "better-sqlite3";
import { eq, inArray } from "drizzle-orm";
import { karachiParts } from "@shared/dates";
import { UserError } from "@shared/errors";
import type { BackupStatus, RestoreInfo } from "@shared/api";
import { appliedMigration, latestKnownMigration, type Db } from "../db/client";
import { backups, type BACKUP_KIND } from "../db/schema";
import { audit } from "./audit";

export type BackupKind = (typeof BACKUP_KIND)[number];
export type Places = { primary: string; secondary: string | null };
export type BackupResult = { path: string; sizeBytes: number; secondary: { path: string } | { skipped: "missing" | "failed" } | null };

export const KEEP_AUTO = 30;
/** Second-folder backups older than this show a warning on the dashboard. */
export const STALE_DAYS = 3;

const NAME_RE = /^SURGICOZ-(\d{4}-\d{2}-\d{2})-(\d{6})(?:-\d+)?-(auto|manual|before_restore|before_update)\.db$/;

/** "SURGICOZ-2026-12-13-103215-auto.db", in Karachi time, so names sort by age. */
export function backupFileName(kind: BackupKind, at = new Date()): string {
  const p = karachiParts(at);
  return `SURGICOZ-${p.y}-${p.m}-${p.d}-${p.hh}${p.mm}${p.ss}-${kind}.db`;
}

function uniquePath(folder: string, name: string): string {
  let path = join(folder, name);
  for (let n = 2; existsSync(path); n++) path = join(folder, name.replace(/-([a-z_]+)\.db$/, `-${n}-$1.db`));
  return path;
}

const fileSize = (p: string) => statSync(p).size;

/** Copies a finished file safely: to ".part", then rename. */
function copySafe(from: string, to: string) {
  const part = to + ".part";
  copyFileSync(from, part);
  renameSync(part, to);
}

/** Keeps the newest KEEP_AUTO automatic backups in a folder; returns the paths removed. */
export function pruneAuto(folder: string, keep = KEEP_AUTO): string[] {
  if (!existsSync(folder)) return [];
  const autos = readdirSync(folder)
    .filter((f) => NAME_RE.exec(f)?.[3] === "auto")
    .sort()
    .reverse();
  const gone = autos.slice(keep).map((f) => join(folder, f));
  gone.forEach((p) => rmSync(p, { force: true }));
  return gone;
}

/**
 * Takes one backup of the open database into the primary folder, then copies it to the
 * second folder when one is set and reachable. A missing second folder is skipped quietly.
 */
/**
 * Writes one backup file into `folder` and touches no tables. Used directly before
 * migrations (the tables may be older than this app); reconcileBackups records it later.
 */
export async function writeBackupFile(sqlite: Database.Database, folder: string, kind: BackupKind): Promise<{ path: string; sizeBytes: number }> {
  mkdirSync(folder, { recursive: true });
  const dest = uniquePath(folder, backupFileName(kind));
  const part = dest + ".part";
  try {
    await sqlite.backup(part);
    renameSync(part, dest);
  } catch (e) {
    rmSync(part, { force: true });
    throw e;
  }
  return { path: dest, sizeBytes: fileSize(dest) };
}

export async function makeBackup(sqlite: Database.Database, db: Db, places: Places, kind: BackupKind, log: (m: string, e?: unknown) => void = () => {}): Promise<BackupResult> {
  const { path: dest, sizeBytes } = await writeBackupFile(sqlite, places.primary, kind);
  db.insert(backups).values({ path: dest, sizeBytes, kind }).run();

  let secondary: BackupResult["secondary"] = null;
  if (places.secondary) {
    if (!existsSync(places.secondary) || !statSync(places.secondary).isDirectory()) {
      secondary = { skipped: "missing" };
    } else {
      try {
        const to = uniquePath(places.secondary, basename(dest));
        copySafe(dest, to);
        db.insert(backups).values({ path: to, sizeBytes, kind }).run();
        secondary = { path: to };
      } catch (e) {
        log("backup: second folder copy failed", e);
        secondary = { skipped: "failed" };
      }
    }
  }

  if (kind === "auto") {
    const gone = [...pruneAuto(places.primary), ...(places.secondary && "path" in (secondary ?? {}) ? pruneAuto(places.secondary) : [])];
    if (gone.length) db.delete(backups).where(inArray(backups.path, gone)).run();
  }
  audit(db, { action: "backup.create", entity: "backup", entityId: basename(dest), after: { kind, path: dest, sizeBytes, secondary } });
  return { path: dest, sizeBytes, secondary };
}

/**
 * Makes the backups table match the files really in the folders: after a restore (the
 * table came from an older file) or after someone deleted backups by hand.
 */
export function reconcileBackups(db: Db, places: Places) {
  const folders = [places.primary, places.secondary].filter((f): f is string => !!f && existsSync(f));
  const rows = db.select().from(backups).all();
  const known = new Set(rows.map((r) => r.path));
  for (const r of rows) {
    const inKnownFolder = folders.includes(dirname(r.path)) || r.path.startsWith(places.primary);
    if (inKnownFolder && !existsSync(r.path)) db.delete(backups).where(eq(backups.id, r.id)).run();
  }
  for (const folder of folders) {
    for (const f of readdirSync(folder)) {
      const m = NAME_RE.exec(f);
      const p = join(folder, f);
      if (!m || known.has(p)) continue;
      const st = statSync(p);
      db.insert(backups).values({ path: p, sizeBytes: st.size, kind: m[3] as BackupKind, createdAt: st.mtime.toISOString() }).run();
    }
  }
}

export function backupStatus(db: Db, places: Places, now = new Date()): BackupStatus {
  const rows = db.select().from(backups).all().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const inFolder = (folder: string) => rows.filter((r) => dirname(r.path) === folder);
  const last = inFolder(places.primary)[0] ?? null;
  const secondaryMissing = !!places.secondary && !(existsSync(places.secondary) && statSync(places.secondary).isDirectory());
  const lastSecondary = places.secondary ? (inFolder(places.secondary)[0] ?? null) : null;
  const staleBefore = new Date(now.getTime() - STALE_DAYS * 864e5).toISOString();
  return {
    primary: places.primary,
    secondary: places.secondary,
    secondaryMissing,
    last: last ? { at: last.createdAt, path: last.path, kind: last.kind, sizeBytes: last.sizeBytes } : null,
    lastSecondaryAt: lastSecondary?.createdAt ?? null,
    secondaryStale: !lastSecondary || lastSecondary.createdAt < staleBefore,
    count: inFolder(places.primary).length,
  };
}

/* ----------------------------------------------------------------- restore */

const SQLITE_MAGIC = "SQLite format 3\u0000";
const REQUIRED_TABLES = ["settings", "products", "batches", "stock_moves", "sales", "customers", "suppliers", "__drizzle_migrations"];

/**
 * Copies `source` to `staged` and checks the copy is a SURGICOZ data file this version can
 * open. The copy is what gets restored, so the file can't change between check and restore.
 */
export function stageRestore(source: string, staged: string, migrationsFolder: string): RestoreInfo {
  if (!existsSync(source)) throw new UserError("That file is not there any more.");
  const head = Buffer.alloc(16);
  const fd = openSync(source, "r");
  try {
    readSync(fd, head, 0, 16, 0);
  } finally {
    closeSync(fd);
  }
  if (head.toString("latin1") !== SQLITE_MAGIC) throw new UserError("That file is not a SURGICOZ backup.");

  for (const ext of ["", "-wal", "-shm"]) rmSync(staged + ext, { force: true });
  copyFileSync(source, staged);
  let sqlite: Database.Database | null = null;
  try {
    sqlite = new Database(staged, { fileMustExist: true });
    const integrity = String(sqlite.pragma("integrity_check", { simple: true }));
    if (integrity !== "ok") throw new UserError("That backup is damaged and can't be restored. Choose an older one.");
    const tables = new Set((sqlite.prepare("select name from sqlite_master where type='table'").all() as { name: string }[]).map((r) => r.name));
    if (!REQUIRED_TABLES.every((t) => tables.has(t))) throw new UserError("That file is not a SURGICOZ backup.");
    if (appliedMigration(sqlite) > latestKnownMigration(migrationsFolder)) {
      throw new UserError("That backup was made by a newer version of SURGICOZ. Update the app first, then restore it.");
    }
    const s = sqlite.prepare("select business_name as name from settings limit 1").get() as { name: string } | undefined;
    if (!s) throw new UserError("That backup has no business details, so it can't be restored.");
    const n = (q: string) => Number((sqlite!.prepare(q).get() as { n: number | null }).n ?? 0);
    const lastActivity = sqlite.prepare("select max(d) as d from (select max(date) as d from sales union all select max(date) from payments union all select max(date) from purchase_orders)").get() as { d: string | null };
    sqlite.pragma("journal_mode = DELETE"); // one self-contained file, no -wal beside it
    const m = NAME_RE.exec(basename(source));
    return {
      file: source,
      sizeBytes: fileSize(staged),
      businessName: s.name,
      products: n("select count(*) as n from products where deleted_at is null"),
      bills: n("select count(*) as n from sales"),
      lastActivity: lastActivity.d,
      takenAt: m ? `${m[1]} ${m[2].slice(0, 2)}:${m[2].slice(2, 4)}` : null,
    };
  } catch (e) {
    sqlite?.close();
    sqlite = null;
    for (const ext of ["", "-wal", "-shm"]) rmSync(staged + ext, { force: true });
    if (e instanceof UserError) throw e;
    throw new UserError("That file is not a SURGICOZ backup.");
  } finally {
    sqlite?.close();
  }
}

/**
 * The licence, second backup folder and printer belong to this PC. When the staged file has
 * none (a shop moved over from the web app), it keeps the ones set here.
 */
export function keepPcSettings(live: Database.Database, staged: string) {
  const file = new Database(staged, { fileMustExist: true });
  try {
    const cols = (d: Database.Database) => new Set((d.pragma("table_info(settings)") as { name: string }[]).map((c) => c.name));
    const [here, there] = [cols(live), cols(file)];
    const now = live.prepare("select * from settings where id = 1").get() as Record<string, string | null> | undefined;
    if (!now) return;
    for (const group of [["licence_key", "licence_business"], ["backup_folder2"], ["default_printer"]]) {
      if (!now[group[0]!] || !group.every((c) => here.has(c) && there.has(c))) continue;
      file.prepare(`update settings set ${group.map((c) => `${c} = ?`).join(", ")} where id = 1 and coalesce(${group[0]}, '') = ''`).run(...group.map((c) => now[c]));
    }
  } finally {
    file.close();
  }
}

/**
 * Puts the staged file in place of the data file. The caller must have CLOSED the live
 * database first (it is checkpointed on close, so its -wal holds nothing).
 */
export function installRestore(staged: string, dataFile: string) {
  if (!existsSync(staged)) throw new UserError("The backup to restore is missing. Choose it again.");
  for (const ext of ["-wal", "-shm"]) rmSync(dataFile + ext, { force: true });
  renameSync(staged, dataFile);
}
