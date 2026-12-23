import { afterEach, describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { count, sql } from "drizzle-orm";
import * as t from "@main/db/schema";
import { hasData, hasPendingMigrations, openDatabase, openRaw, runMigrations } from "@main/db/client";
import { backupStatus, installRestore, KEEP_AUTO, keepPcSettings, makeBackup, pruneAuto, reconcileBackups, stageRestore, writeBackupFile } from "@main/services/backup";
import { workItems } from "@main/services/dashboard";
import { exportEverything } from "@main/services/export-all";
import { saveBusiness } from "@main/services/settings";
import { seedFirstRun } from "@main/services/seed";
import { BusinessInput } from "@shared/schemas";
import { unzipSync } from "fflate";
import ExcelJS from "exceljs";
import { MIGRATIONS, ROOT } from "./helpers";

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "surgicoz-test-"));
  dirs.push(d);
  return d;
};
/** Databases a test opened: Windows can't delete a folder while a file in it is open. */
const opened: Database.Database[] = [];
afterEach(() => {
  for (const db of opened.splice(0)) if (db.open) db.close();
  dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
});

/** A real data file on disk, seeded like a first run. */
async function shop() {
  const root = tmp();
  const file = join(root, "surgicoz.db");
  const o = openDatabase(file, MIGRATIONS);
  opened.push(o.sqlite);
  await seedFirstRun(o.db, ROOT);
  return { ...o, root, file, primary: join(root, "SURGICOZ Backups") };
}

/** Every table's rows, for exact comparison (photos compared by length). */
function snapshot(sqlite: Database.Database) {
  const names = (sqlite.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name <> 'backups' order by name").all() as { name: string }[]).map((r) => r.name);
  return Object.fromEntries(names.map((n) => [n, JSON.stringify(sqlite.prepare(`select * from "${n}" order by rowid`).all(), (_k, v) => (v && v.type === "Buffer" ? v.data.length : v))]));
}

describe("backups", () => {
  it("creates a valid backup file with SQLite's online backup, records it and audits it", async () => {
    const s = await shop();
    const r = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: null }, "manual");
    expect(existsSync(r.path)).toBe(true);
    expect(r.path).toMatch(/SURGICOZ-\d{4}-\d{2}-\d{2}-\d{6}-manual\.db$/);
    expect(readdirSync(s.primary).some((f) => f.endsWith(".part"))).toBe(false);
    const b = new Database(r.path, { readonly: true });
    expect(b.pragma("integrity_check", { simple: true })).toBe("ok");
    expect((b.prepare("select count(*) as n from products").get() as { n: number }).n).toBe(106);
    b.close();
    expect(s.db.select().from(t.backups).all()).toHaveLength(1);
    expect(s.db.select().from(t.auditLog).where(sql`${t.auditLog.action} = 'backup.create'`).all()).toHaveLength(1);
    expect(backupStatus(s.db, { primary: s.primary, secondary: null })).toMatchObject({ count: 1, secondaryStale: true, last: { kind: "manual" } });
  });

  it("copies to the second folder, and skips it quietly when it is missing", async () => {
    const s = await shop();
    const second = join(s.root, "usb");
    const missing = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: second }, "auto");
    expect(missing.secondary).toEqual({ skipped: "missing" });
    expect(existsSync(missing.path)).toBe(true);
    const st = backupStatus(s.db, { primary: s.primary, secondary: second });
    expect(st.secondaryMissing).toBe(true);
    expect(workItems(st)[0].title).toBe("Second backup folder not found");

    mkdirSync(second);
    const ok = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: second }, "auto");
    expect(ok.secondary && "path" in ok.secondary && existsSync(ok.secondary.path)).toBe(true);
    const st2 = backupStatus(s.db, { primary: s.primary, secondary: second });
    expect(st2).toMatchObject({ secondaryMissing: false, secondaryStale: false });
    expect(workItems(st2)).toEqual([]);
    // 4 days later with no new backup there: the dashboard warns.
    const later = new Date(Date.now() + 4 * 864e5);
    expect(workItems(backupStatus(s.db, { primary: s.primary, secondary: second }, later), later)[0].title).toMatch(/4 days ago/);
    expect(workItems(backupStatus(s.db, { primary: s.primary, secondary: null }))[0].title).toBe("Backups are only on this PC");
  });

  it("keeps only the newest 30 automatic backups, and never prunes manual ones", () => {
    const d = tmp();
    for (let i = 0; i < 35; i++) writeFileSync(join(d, `SURGICOZ-2026-12-${String(1 + (i % 28)).padStart(2, "0")}-${String(100000 + i)}-auto.db`), "x");
    writeFileSync(join(d, "SURGICOZ-2026-11-01-090000-manual.db"), "x");
    writeFileSync(join(d, "notes.txt"), "x");
    const gone = pruneAuto(d);
    expect(gone).toHaveLength(5);
    const left = readdirSync(d);
    expect(left.filter((f) => f.endsWith("-auto.db"))).toHaveLength(KEEP_AUTO);
    expect(left).toContain("SURGICOZ-2026-11-01-090000-manual.db");
    expect(left).toContain("notes.txt");
  });

  it("restore brings the data back exactly", async () => {
    const s = await shop();
    const r = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: null }, "manual");
    const inBackup = new Database(r.path, { readonly: true });
    const before = snapshot(inBackup); // exactly what the backup file holds
    inBackup.close();

    // Change the data after the backup.
    saveBusiness(s.db, BusinessInput.parse({ invoicePrefix: "SSS-", businessName: "Changed name", address: "x", phone: "", openingCash: "500" }));
    s.db.insert(t.expenses).values({ date: "2026-12-13", title: "Van repair", amount: 250000, method: "cash" }).run();
    expect(snapshot(s.sqlite)).not.toEqual(before);

    const staged = join(s.root, "restore-staging.db");
    const info = stageRestore(r.path, staged, MIGRATIONS);
    expect(info).toMatchObject({ businessName: "Sajjad Surgical Supply", products: 106, bills: 0 });
    s.sqlite.close();
    installRestore(staged, s.file);

    const again = openRaw(s.file);
    opened.push(again.sqlite);
    runMigrations(again.db, MIGRATIONS);
    expect(again.integrity).toBe("ok");
    expect(snapshot(again.sqlite)).toEqual(before);
    expect(again.db.select({ n: count() }).from(t.expenses).get()!.n).toBe(0);
    reconcileBackups(again.db, { primary: s.primary, secondary: null });
    expect(again.db.select().from(t.backups).all().map((b) => b.path)).toContain(r.path);
    again.sqlite.close();
  });

  it("a restored file without a licence, second folder or printer keeps this PC's; its own are not replaced", async () => {
    const s = await shop();
    const r = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: null }, "manual");
    const staged = join(s.root, "restore-staging.db");
    stageRestore(r.path, staged, MIGRATIONS);
    const set = (db: Database.Database, k: string) => db.prepare("update settings set licence_key = ?, licence_business = ?, backup_folder2 = ?, default_printer = ?").run(k, `${k} shop`, `${k} folder`, `${k} printer`);
    const get = () => {
      const db = new Database(staged);
      const row = db.prepare("select licence_key as k, licence_business as b, backup_folder2 as f, default_printer as p from settings").get();
      db.close();
      return row;
    };
    set(s.sqlite, "pc");
    keepPcSettings(s.sqlite, staged);
    expect(get()).toEqual({ k: "pc", b: "pc shop", f: "pc folder", p: "pc printer" });
    set(s.sqlite, "other");
    keepPcSettings(s.sqlite, staged);
    expect(get()).toEqual({ k: "pc", b: "pc shop", f: "pc folder", p: "pc printer" });
  });

  it("refuses files that are not SURGICOZ backups, and backups from a newer version", async () => {
    const d = tmp();
    const staged = join(d, "staged.db");
    writeFileSync(join(d, "text.db"), "hello, not a database");
    expect(() => stageRestore(join(d, "text.db"), staged, MIGRATIONS)).toThrow("not a SURGICOZ backup");

    const other = new Database(join(d, "other.db"));
    other.exec("create table notes(x)");
    other.close();
    expect(() => stageRestore(join(d, "other.db"), staged, MIGRATIONS)).toThrow("not a SURGICOZ backup");
    expect(existsSync(staged)).toBe(false);

    const s = await shop();
    s.sqlite.prepare("insert into __drizzle_migrations (hash, created_at) values ('future', ?)").run(Date.now() + 1e12);
    const r = await makeBackup(s.sqlite, s.db, { primary: s.primary, secondary: null }, "manual");
    expect(() => stageRestore(r.path, staged, MIGRATIONS)).toThrow("newer version");
  });

  it("before migrations: knows when an update is pending and can write a file-only backup", async () => {
    const d = tmp();
    const raw = openRaw(join(d, "surgicoz.db"));
    opened.push(raw.sqlite);
    expect(hasData(raw.sqlite)).toBe(false);
    expect(hasPendingMigrations(raw.sqlite, MIGRATIONS)).toBe(true);
    runMigrations(raw.db, MIGRATIONS);
    expect(hasPendingMigrations(raw.sqlite, MIGRATIONS)).toBe(false);
    await seedFirstRun(raw.db, ROOT);
    expect(hasData(raw.sqlite)).toBe(true);
    const b = await writeBackupFile(raw.sqlite, join(d, "b"), "before_update");
    expect(b.path).toMatch(/before_update\.db$/);
    expect(raw.db.select().from(t.backups).all()).toHaveLength(0); // file only, no table writes
  });

  it("export everything zips the database and an Excel copy of every table", async () => {
    const s = await shop();
    const zip = unzipSync(new Uint8Array(await exportEverything(s.sqlite, join(s.root, "tmp-export.db"))));
    expect(Object.keys(zip).sort()).toEqual(["surgicoz-tables.xlsx", "surgicoz.db"]);
    expect(Buffer.from(zip["surgicoz.db"].subarray(0, 15)).toString()).toBe("SQLite format 3");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(zip["surgicoz-tables.xlsx"]) as unknown as ArrayBuffer);
    const products = wb.getWorksheet("products")!;
    expect(products.rowCount).toBe(107); // header + 106
    const head = (products.getRow(1).values as string[]).slice(1);
    const cost = products.getRow(2).getCell(head.indexOf("cost_price") + 1).value;
    expect(cost).toBe(45); // P001 costs Rs 45, shown in rupees
    expect(existsSync(join(s.root, "tmp-export.db"))).toBe(false);
  });
});
