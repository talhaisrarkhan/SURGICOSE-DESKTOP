/**
 * pnpm import:web <full-database.dump> <folder> [agency name]
 *
 * Turns one shop of the SURGICOZ WEB app into a backup file this app can restore
 * (Settings → Backup → Restore from a backup…). For moving a shop over once: the restored
 * file replaces what is on the PC, it is never merged.
 *
 * The dump comes from the web project's `pnpm live:export`. It is only read, on this PC, with
 * pg_restore. Ids, prices and dates are copied as they are; nothing is worked out again.
 * Anything this script does not fully understand stops it: no guessing with money or stock.
 * Not copied: web logins and sessions, support questions, and the licence (one per PC).
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { openDatabase } from "../src/main/db/client";
import { backupFileName } from "../src/main/services/backup";
import { moneyTotals, stockTotals } from "./import-web-check";

type Row = Record<string, string | null>;
const ROOT = resolve(__dirname, "..");
const [dump, folder, shop] = process.argv.slice(2);

function stop(msg: string): never {
  throw new Error(msg);
}

/** Reads `pg_restore`'s COPY text: tabs between values, \N for null, backslash escapes. */
function readDump(file: string): Map<string, Row[]> {
  const text = execFileSync("pg_restore", ["--data-only", "--schema=public", "-f", "-", file], { maxBuffer: 2 ** 30 }).toString("utf8");
  const ESC: Record<string, string> = { n: "\n", t: "\t", r: "\r", b: "\b", f: "\f", v: "\v" };
  const value = (v: string) => (v === "\\N" ? null : v.replace(/\\(.)/g, (_, c: string) => ESC[c] ?? c));
  const out = new Map<string, Row[]>();
  let rows: Row[] | null = null;
  let cols: string[] = [];
  for (const line of text.split("\n")) {
    if (rows) {
      if (line === "\\.") rows = null;
      else {
        const v = line.split("\t");
        rows.push(Object.fromEntries(cols.map((c, i) => [c, value(v[i]!)])));
      }
      continue;
    }
    const m = /^COPY public\.(\w+) \((.*)\) FROM stdin;$/.exec(line);
    if (!m) continue;
    cols = m[2]!.split(",").map((c) => c.trim().replace(/"/g, ""));
    out.set(m[1]!, (rows = []));
  }
  return out;
}

const iso = (v: string) => new Date(v.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();
const BYTES = new Set(["large", "thumb"]);
/** Parents before children. */
const TABLES = ["categories", "products", "product_images", "suppliers", "purchase_orders", "purchase_lines", "batches", "stock_moves", "customers", "sales", "sale_lines", "returns", "return_lines", "supplier_returns", "supplier_return_lines", "supplier_refunds", "payments", "expenses"];
/** The history shown in Settings and kept for questions about prices. Logins stay behind. */
const HISTORY = /^(product|batch|purchase|supplier|customer|expense|category|stock|sale|return|payment)\./;

async function main() {
  if (!dump || !folder) stop("Use: pnpm import:web <full-database.dump> <folder> [agency name]");
  const web = readDump(resolve(dump));
  const agencies = web.get("agencies") ?? [];
  const pick = shop ? agencies.filter((a) => a["name"] === shop) : agencies;
  if (pick.length !== 1) stop(`Choose one shop by name: ${agencies.map((a) => a["name"]).join(", ") || "none in this file"}`);
  const agency = pick[0]!["id"];
  const get = (t: string) => (web.get(t) ?? []).filter((r) => r["agency_id"] === agency);

  // Things this app stores differently. None existed when this was written, so they are refused, not guessed.
  for (const t of web.keys()) {
    const n = get(t).filter((r) => r["voided_at"] || r["replaced_by_id"]).length;
    if (n) stop(`${n} deleted or edited rows in ${t} (made with the web app's edit and delete). This import does not know them yet.`);
  }
  if (get("stock_moves").some((m) => m["reason"] === "void")) stop("Stock moves from deleted bills are not known yet.");
  if (get("purchase_orders").some((o) => o["status"] === "cancelled")) stop("Cancelled purchase orders are not known yet.");
  if (get("held_bills").some((h) => !h["closed_at"])) stop("There are bills on hold in the web app. Finish or clear them first, then export again.");

  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const file = join(resolve(folder), backupFileName("manual"));
  if (existsSync(file)) stop(`${file} exists already`);
  const { sqlite } = openDatabase(file, join(ROOT, "drizzle"));
  try {
    const insert = (table: string, r: Record<string, unknown>) => {
      const k = Object.keys(r);
      sqlite.prepare(`insert into "${table}" (${k.map((c) => `"${c}"`).join(",")}) values (${k.map(() => "?").join(",")})`).run(...Object.values(r));
    };
    const copy = (table: string, row: Row, over: Record<string, unknown> = {}) => {
      const cols = sqlite.pragma(`table_info("${table}")`) as { name: string; type: string }[];
      const r: Record<string, unknown> = {};
      for (const { name, type } of cols) {
        const v = row[name];
        if (v === undefined) continue;
        if (v === null) r[name] = null;
        else if (name.endsWith("_at")) r[name] = iso(v);
        else if (BYTES.has(name)) r[name] = Buffer.from(v.replace(/^\\x/, ""), "hex");
        else if (/int/i.test(type)) {
          const n = v === "t" ? 1 : v === "f" ? 0 : Number(v);
          if (!Number.isSafeInteger(n)) stop(`${table}.${name}: "${v}" is not a whole number`);
          r[name] = n;
        } else r[name] = v;
      }
      insert(table, { ...r, ...over });
    };

    const counts: Record<string, number> = {};
    sqlite.transaction(() => {
      const s = get("settings")[0] ?? stop("The shop has no settings.");
      const on = s["warranty_enabled"] === "t";
      copy("settings", { ...s, id: "1", warranty_notes: undefined as unknown as null }, {
        warranty_name: on ? (s["warranty_name"] ?? "") : "",
        warranty_father: on ? (s["warranty_father_name"] ?? "") : "",
        warranty_cnic: on ? (s["warranty_cnic"] ?? "") : "",
        ...(s["warranty_notes"] ? { warranty_notes: s["warranty_notes"] } : {}),
      });
      for (const t of TABLES) {
        for (const r of get(t)) copy(t, r, t === "customers" && r["type"] === "person" ? { type: "pharmacy", is_person: 1 } : {});
        counts[t] = get(t).length;
      }
      for (const o of get("orders")) {
        const number = Number(/(\d+)$/.exec(o["number"] ?? "")?.[1] ?? stop(`Order number ${o["number"]}`));
        const status = ({ pending: "waiting", confirmed: "billed", rejected: "cancelled", cancelled: "cancelled" } as Record<string, string>)[o["status"]!] ?? stop(`Order status ${o["status"]}`);
        copy("customer_orders", { ...o, number: String(number), status });
      }
      for (const l of get("order_lines")) copy("customer_order_lines", l);
      counts["orders"] = get("orders").length;
      for (const a of get("audit_log")) if (HISTORY.test(a["action"]!)) copy("audit_log", a);
      insert("audit_log", { id: crypto.randomUUID(), action: "app.import_web", entity: "settings", entity_id: "1", after: JSON.stringify(counts), created_at: new Date().toISOString() });
    })();

    const broken = sqlite.pragma("foreign_key_check") as unknown[];
    if (broken.length) stop(`${broken.length} rows point to something missing`);
    const q = (query: string) => sqlite.prepare(query).all() as Record<string, string | number | null>[];
    // The same sums on both sides, worked out separately from the web rows and from the new file.
    const same = (what: string, a: unknown, b: unknown) => {
      if (JSON.stringify(a) !== JSON.stringify(b)) stop(`${what} differ:\n${JSON.stringify(a)}\n${JSON.stringify(b)}`);
      console.log(`  same: ${what}`);
    };
    same("money totals", moneyTotals(get), moneyTotals((t) => q(`select * from ${t}`)));
    same("stock of every batch", stockTotals(get), stockTotals((t) => q(`select * from ${t}`)));
    const wrong = q("select b.id from batches b where b.qty_on_hand <> (select coalesce(sum(m.qty), 0) from stock_moves m where m.batch_id = b.id)").length;
    if (wrong) stop(`${wrong} batches do not match their stock moves`);

    sqlite.pragma("wal_checkpoint(TRUNCATE)");
    sqlite.pragma("journal_mode = DELETE");
    if (sqlite.pragma("integrity_check", { simple: true }) !== "ok") stop("The new file failed its check");
    console.log(counts);
  } catch (e) {
    sqlite.close();
    for (const x of ["", "-wal", "-shm"]) rmSync(file + x, { force: true });
    throw e;
  }
  sqlite.close();
  chmodSync(file, 0o600);
  console.log(`Backup file: ${file}`);
}

main().catch((e) => {
  console.error("Stopped:", e instanceof Error ? e.message : e);
  process.exit(1);
});
