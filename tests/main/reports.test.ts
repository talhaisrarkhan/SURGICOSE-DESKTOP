import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import { eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as cus from "@main/services/customers";
import { createExpense } from "@main/services/money";
import * as rep from "@main/services/reports";
import { reportFilename, reportWorkbook } from "@main/services/report-excel";
import * as sal from "@main/services/sales";
import { moveStock } from "@main/services/stock-moves";
import { addDays } from "@shared/dates";
import { CustomerInput, CustomerPaymentInput, ExpenseInput, ReturnInput, SaleInput } from "@shared/schemas";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);

/** A fresh shop: one product (cost Rs 60) with stock, one pharmacy customer, opening cash Rs 1,000. */
async function shop() {
  const { db } = await seededDb();
  db.update(t.settings).set({ openingCash: 100000 }).run();
  const cat = db.select().from(t.categories).get()!;
  const p = db
    .insert(t.products)
    .values({ sku: "R-1", name: "Drip set", categoryId: cat.id, unit: "pc", costPrice: 6000, hospitalPrice: 11000, pharmacyPrice: 10000, minStock: 0, hasExpiry: false })
    .returning()
    .get().id;
  run(db, (tx) => {
    const b = tx.insert(t.batches).values({ productId: p, batchNo: "D1", qtyOnHand: 0, cost: 6000 }).returning().get();
    moveStock(tx, { batchId: b.id, qty: 500, reason: "opening" });
  });
  const c = run(db, (tx) => cus.createCustomer(tx, CustomerInput.parse({ name: "Ayub Pharmacy", type: "pharmacy", location: "Abbottabad", phone: "", whatsapp: "", email: "" }))).id;
  const walkIn = db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).get()!.id;
  const sell = (customerId: string, qty: number, day: string, method: "cash" | "credit" = "cash", discount = "") =>
    run(db, (tx) => sal.createSale(tx, SaleInput.parse({ customerId, lines: [{ productId: p, qty: String(qty), unitPrice: "100", batchId: null }], discount, method, advance: "", note: "" }), day));
  return { db, p, c, walkIn, sell };
}

describe("report from the data file", () => {
  it("Sold for − Bought for − Expenses = Profit, with returns on their own day", async () => {
    const { db, c, walkIn, sell } = await shop();
    sell(walkIn, 10, TODAY, "cash", "50"); // sold 1000 − 50 = 950, cost 600
    const s2 = sell(c, 5, addDays(TODAY, -2), "credit"); // sold 500, cost 300
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s2.id)).get()!;
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId: s2.id, lines: [{ saleLineId: line.id, qty: "1" }], refundMethod: "cash", note: "" }), TODAY));
    run(db, (tx) => createExpense(tx, ExpenseInput.parse({ date: TODAY, title: "Tea", amount: "70", method: "cash" }), TODAY));

    const r = rep.buildReport(db, "7", TODAY, TODAY);
    expect(r.summary).toMatchObject({ soldFor: 135000, boughtFor: 84000, expenses: 7000, profit: 44000, bills: 2 });
    expect(r.items[0]).toMatchObject({ qty: 14, soldFor: 135000, boughtFor: 84000 });
    expect(r.series).toHaveLength(7);
    expect(r.series.at(-1)).toMatchObject({ day: TODAY, value: 95000 - 10000, bills: 1 });

    const daily = rep.buildReport(db, "daily", TODAY, TODAY);
    expect(daily.summary).toMatchObject({ soldFor: 85000, boughtFor: 54000, bills: 1 });
    expect(daily.series).toHaveLength(14);
    expect(daily.prevText).toBe("the day before");
  });

  it("money received, new credit, credit to collect and the cash position agree", async () => {
    const { db, c, walkIn, sell } = await shop();
    sell(walkIn, 3, TODAY); // cash in 300
    sell(c, 10, TODAY, "credit"); // new credit 1000
    run(db, (tx) => cus.receivePayment(tx, CustomerPaymentInput.parse({ customerId: c, amount: "400", taxDeducted: "", method: "bank", date: TODAY, note: "" }), TODAY));
    run(db, (tx) => createExpense(tx, ExpenseInput.parse({ date: TODAY, title: "Rent", amount: "250", method: "cash" }), TODAY));
    const r = rep.buildReport(db, "daily", TODAY, TODAY);
    expect(r.summary).toMatchObject({ moneyReceived: 70000, newCredit: 100000, collected: 40000, moneyOut: 25000 });
    expect(r.creditToCollect).toBe(60000);
    // The seed already paid wholesalers before today; today adds 300 + 400 − 250.
    const before = rep.cashPosition(db, addDays(TODAY, -1));
    expect(r.cashNow - before).toBe(45000);
    const paidOut = db.select().from(t.payments).where(eq(t.payments.direction, "out")).all().reduce((x, p) => x + p.amount, 0);
    expect(before).toBe(100000 - paidOut);
    expect(r.money.map((m) => m.kind).sort()).toEqual(["Bill paid", "Expense", "Payment received"]);
  });

  it("never reports past today", async () => {
    const { db } = await shop();
    const r = rep.buildReport(db, "30", addDays(TODAY, 40), TODAY);
    expect(r.period).toMatchObject({ to: TODAY, from: addDays(TODAY, -29) });
    expect(r.prev.to).toBe(addDays(TODAY, -30));
  });
});

describe("expenses", () => {
  it("refuses a future date and writes an audit row", async () => {
    const { db } = await shop();
    expect(() => run(db, (tx) => createExpense(tx, ExpenseInput.parse({ date: addDays(TODAY, 1), title: "X", amount: "5", method: "cash" }), TODAY))).toThrow(/future/);
    expect(ExpenseInput.safeParse({ date: TODAY, title: "", amount: "5", method: "cash" }).success).toBe(false);
    const e = run(db, (tx) => createExpense(tx, ExpenseInput.parse({ date: TODAY, title: "Transport", amount: "120", method: "jazzcash" }), TODAY));
    expect(db.select().from(t.auditLog).where(eq(t.auditLog.entityId, e.id)).get()?.action).toBe("expense.create");
  });
});

describe("dashboard", () => {
  it("tiles, 14 bars, past-due work item first after backups, latest bills", async () => {
    const { db, c, walkIn, sell } = await shop();
    sell(walkIn, 2, TODAY);
    sell(c, 4, addDays(TODAY, -40), "credit");
    const d = rep.dashboard(db, TODAY, [{ tone: "bad", icon: "backup", action: "Open", title: "Backups are only on this PC", detail: "", to: "/settings" }]);
    expect(d).toMatchObject({ salesToday: 20000, billsToday: 1, profitToday: 8000, creditToCollect: 40000 });
    expect(d.series).toHaveLength(14);
    expect(d.work[0]!.title).toMatch(/Backups/);
    expect(d.work[1]).toMatchObject({ title: "Collect from Ayub Pharmacy", to: `/customers/${c}?pay=1` });
    expect(d.work.length).toBeLessThanOrEqual(4);
    // Newest saved first, whatever the bill date.
    expect(d.latest.map((b) => b.customer)).toEqual(["Ayub Pharmacy", "Walk-in customer"]);
  });
});

describe("Excel report", () => {
  it("has the seven sheets with frozen headers, filters and SUM totals", async () => {
    const { db, c, walkIn, sell } = await shop();
    sell(walkIn, 2, TODAY);
    sell(c, 3, TODAY, "credit");
    const r = rep.buildReport(db, "7", TODAY, TODAY);
    expect(reportFilename(r)).toBe("SURGICOZ report 7 Dec 2026 to 13 Dec 2026.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await reportWorkbook(r)) as unknown as ArrayBuffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Summary", "Items", "Customers", "Demographics", "Bills", "Credit", "Money"]);
    const items = wb.getWorksheet("Items")!;
    expect(items.views[0]).toMatchObject({ state: "frozen", ySplit: 3 });
    expect(items.autoFilter).toBeTruthy();
    expect(items.getCell("A3").font?.bold).toBe(true);
    expect(items.getCell("C5").value).toEqual({ formula: "SUM(C4:C4)" });
    expect(items.getCell("D4").numFmt).toBe('"Rs "#,##0');
    expect(wb.getWorksheet("Bills")!.getCell("A4").numFmt).toBe("d mmm yyyy");
    expect(wb.getWorksheet("Summary")!.getCell("B8").value).toEqual({ formula: "B4-B5-B6-B7" });
  });
});
