/**
 * pnpm seed:demo [file] — makes a SEPARATE demo database full of fake data (brief §7):
 * the normal first-run seed plus 7 customers, dated batches, expenses and 60 days of bills.
 * Default file: demo/surgicoz.db in this folder. Open the app on it with `pnpm demo`.
 *
 * It never touches the real data file: it refuses any path inside the app's own data or
 * backup folders, and only replaces a file that is itself a demo database.
 */
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { openDatabase, openRaw } from "../src/main/db/client";
import { seedFirstRun } from "../src/main/services/seed";
import { today } from "../src/shared/dates";
import { isDemo, loadDemo } from "./demo-data";

const ROOT = resolve(__dirname, "..");
const target = resolve(process.argv[2] || join(ROOT, "demo", "surgicoz.db"));

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

// Where the installed app keeps real data (Windows, Linux, macOS) and its backups.
const appData = process.env["APPDATA"] || join(homedir(), ".config");
const forbidden = [
  join(appData, "SURGICOZ"),
  join(appData, "surgicoz-desktop"),
  join(homedir(), "Library", "Application Support", "SURGICOZ"),
  join(homedir(), "Documents", "SURGICOZ Backups"),
].map((p) => resolve(p).toLowerCase() + sep);
if (forbidden.some((f) => (target.toLowerCase() + sep).startsWith(f))) fail(`Refusing: ${target} is in the app's real data or backup folder. Demo data goes in its own file.`);

async function main() {
  if (existsSync(target)) {
    const o = openRaw(target);
    const demo = (() => {
      try {
        return isDemo(o.db);
      } catch {
        return false;
      }
    })();
    o.sqlite.close();
    if (!demo) fail(`Refusing: ${target} exists and is not a demo database. Choose another file.`);
    for (const ext of ["", "-wal", "-shm"]) rmSync(target + ext, { force: true });
  }
  mkdirSync(dirname(target), { recursive: true });
  const { db, sqlite } = openDatabase(target, join(ROOT, "drizzle"));
  await seedFirstRun(db, ROOT, "full");
  const r = loadDemo(db, today());
  sqlite.close();
  console.log(`Demo database: ${target}`);
  console.log(`Fake data: ${r.customers} customers, ${r.datedBatches} dated batches, ${r.expenses} expenses, ${r.bills} bills over 60 days, ${r.payments} payments, ${r.returns} returns.`);
}

main().catch((e) => fail(e instanceof Error ? e.stack ?? e.message : String(e)));
