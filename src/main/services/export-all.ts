/**
 * "Export everything" (§6.13): one zip with a backup copy of the database and an Excel
 * copy of every table, so the owner (or an accountant) can read the data without the app.
 */
import { readFileSync, rmSync } from "node:fs";
import ExcelJS from "exceljs";
import type Database from "better-sqlite3";
import { zipSync } from "fflate";

const isMoneyColumn = (c: string) => /(price|cost|amount|total|subtotal|discount|tax|paid_at_sale|balance|cash|refund|rate$|opening)/.test(c) && !/_bp$|tax_enabled|rate_bp/.test(c);

/** One sheet per table. Photos are left out (noted by size). Money columns are shown in rupees. */
export async function tablesWorkbook(sqlite: Database.Database): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SURGICOZ";
  const tables = (sqlite.prepare("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name not like '\\_\\_%' escape '\\' order by name").all() as { name: string }[]).map((r) => r.name);
  const about = wb.addWorksheet("About");
  about.addRows([["SURGICOZ data export"], [`Made ${new Date().toISOString()}`], ["Money columns are in rupees. Photos are not included in this file; they are in surgicoz.db."], [], ["Table", "Rows"]]);
  about.getRow(1).font = { bold: true, size: 14 };
  for (const t of tables) {
    const cols = (sqlite.prepare(`pragma table_info("${t}")`).all() as { name: string }[]).map((c) => c.name);
    const rows = sqlite.prepare(`select * from "${t}"`).all() as Record<string, unknown>[];
    about.addRow([t, rows.length]);
    const ws = wb.addWorksheet(t.slice(0, 31));
    ws.addRow(cols).font = { bold: true };
    ws.views = [{ state: "frozen", ySplit: 1 }];
    for (const r of rows) {
      ws.addRow(
        cols.map((c) => {
          const v = r[c];
          if (Buffer.isBuffer(v)) return `[photo, ${v.length} bytes]`;
          if (typeof v === "number" && isMoneyColumn(c)) return v / 100;
          return v as ExcelJS.CellValue;
        }),
      );
    }
    cols.forEach((c, i) => {
      ws.getColumn(i + 1).width = Math.min(40, Math.max(10, c.length + 2));
      if (isMoneyColumn(c)) ws.getColumn(i + 1).numFmt = '"Rs "#,##0.00';
    });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Builds the zip in memory: surgicoz.db (an online backup) + surgicoz-tables.xlsx. */
export async function exportEverything(sqlite: Database.Database, tmpDbPath: string): Promise<Buffer> {
  rmSync(tmpDbPath, { force: true });
  await sqlite.backup(tmpDbPath);
  try {
    const db = readFileSync(tmpDbPath);
    const xlsx = await tablesWorkbook(sqlite);
    return Buffer.from(zipSync({ "surgicoz.db": [new Uint8Array(db), { level: 6 }], "surgicoz-tables.xlsx": [new Uint8Array(xlsx), { level: 0 }] }));
  } finally {
    rmSync(tmpDbPath, { force: true });
  }
}
