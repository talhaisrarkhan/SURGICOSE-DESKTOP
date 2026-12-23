import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import type { BackupStatus, BillsPage, PosData } from "../../src/shared/api";
import type { Report } from "../../src/shared/report";
import { expect, LICENCE_KEY, test } from "./fixture";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

test("export the 30-day Excel file: 7 sheets and the right totals", async ({ app }) => {
  const file = join(app.dir, "report.xlsx");
  await app.answerDialog(file);
  await app.go("reports");
  await app.page.getByRole("button", { name: "Export", exact: true }).click();
  await expect.poll(() => existsSync(file) && statSync(file).size > 0).toBe(true);

  const r = await app.api<Report>("reports.get", { kind: "30", end: today() });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Items", "Customers", "Demographics", "Bills", "Credit", "Money"]);
  const summary = wb.getWorksheet("Summary")!;
  const row = (label: string) => {
    let v: unknown;
    summary.eachRow((rw) => {
      if (rw.getCell(1).value === label) v = rw.getCell(2).value;
    });
    return v;
  };
  expect(r.summary.bills).toBeGreaterThan(50);
  expect(row("Sold for")).toBe(r.summary.soldFor / 100);
  expect(row("Bills")).toBe(r.summary.bills);
  expect(row("Money received")).toBe(r.summary.moneyReceived / 100);
});

test("back up now, change data, restore: the data matches the backup", async ({ app }) => {
  const bills = async () => (await app.api<BillsPage>("sales.list", { q: "", filter: "all", page: 0 })).rows;
  await app.go("settings");
  await app.page.getByRole("button", { name: "Back up now" }).click();
  await expect.poll(async () => (await app.api<BackupStatus>("backup.status")).last?.kind).toBe("manual");
  const backup = (await app.api<BackupStatus>("backup.status")).last!.path;
  const billsAtBackup = (await bills()).map((b) => b.invoiceNo);

  // A new bill after the backup.
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const sale = await app.api<{ invoiceNo: string }>("sales.create", {
    customerId: pos.customers.find((c) => c.isWalkIn)!.id,
    lines: [{ productId: p.id, qty: "1", unitPrice: String(p.pharmacyPrice / 100), batchId: null }],
    discount: "",
    method: "cash",
    advance: "",
    note: "",
  });
  expect((await bills()).map((x) => x.invoiceNo)).toContain(sale.invoiceNo);

  await app.answerDialog(backup);
  await app.page.getByRole("button", { name: "Restore from a backup…" }).click();
  const closed = app.electron.waitForEvent("close");
  await app.page.getByRole("button", { name: "Restore and restart" }).click();
  await closed;

  await app.restart();
  const now = (await bills()).map((x) => x.invoiceNo);
  expect(now).toEqual(billsAtBackup);
  expect(now).not.toContain(sale.invoiceNo);
  // The bill made after the backup is safe in the before_restore backup.
  expect((await app.api<BackupStatus>("backup.status")).last).toBeTruthy();
});

test("dark mode and the Ocean accent are kept after a restart", async ({ app }) => {
  await app.page.getByRole("button", { name: "Appearance" }).click();
  const panel = app.page.getByRole("dialog", { name: "Appearance" });
  await panel.getByRole("radio", { name: "Dark" }).click();
  await panel.getByRole("radio", { name: "Ocean" }).click();
  await expect(app.page.locator("html")).toHaveAttribute("data-mode", "dark");
  await expect(app.page.locator("html")).toHaveAttribute("data-accent", "ocean");

  await app.restart();
  await expect(app.page.locator("html")).toHaveAttribute("data-mode", "dark");
  await expect(app.page.locator("html")).toHaveAttribute("data-accent", "ocean");
});

test.describe("without a licence", () => {
  test.use({ licensed: false });

  test("everything opens read-only, backups work, and the key unlocks saving", async ({ app }) => {
    await expect(app.page).toHaveURL(/#\/licence/);
    await app.go("sale");
    await expect(app.page.getByTestId("read-only")).toBeVisible();
    const pos = await app.api<PosData>("sales.pos");
    const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate)!;
    const p = pos.products.find((x) => x.id === b.productId)!;
    const bill = { customerId: pos.customers.find((c) => c.isWalkIn)!.id, lines: [{ productId: p.id, qty: "1", unitPrice: String(p.pharmacyPrice / 100), batchId: null }], discount: "", method: "cash", advance: "", note: "" };
    const sell = () => app.page.evaluate((a) => (window as unknown as { api: { sales: { create: (x: unknown) => Promise<unknown> } } }).api.sales.create(a).then(() => "sold", (e: Error) => e.message), bill);
    expect(await sell()).toMatch(/read-only/);
    await app.api("backup.now");

    await app.page.getByRole("link", { name: "Enter licence key" }).click();
    await app.page.getByLabel("Licence key").fill(LICENCE_KEY);
    await app.page.getByRole("button", { name: "Save licence key" }).click();
    await expect(app.page.getByTestId("read-only")).toHaveCount(0);
    expect(await sell()).toBe("sold");
  });
});
