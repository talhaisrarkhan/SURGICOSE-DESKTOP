import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as cat from "@main/services/catalog";
import * as cus from "@main/services/customers";
import * as rep from "@main/services/reports";
import * as sal from "@main/services/sales";
import { moveStock } from "@main/services/stock-moves";
import { productLedger } from "@main/services/stock-queries";
import { priceListWorkbook } from "@main/services/report-excel";
import { CustomerInput, KioskOrderInput, ReturnInput, SaleInput } from "@shared/schemas";
import { priceListText } from "@shared/pricelist";
import ExcelJS from "exceljs";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);

/** One product: cost Rs 60, hospital Rs 110, pharmacy Rs 100, 20 in stock; a hospital and a pharmacy. */
async function shop() {
  const { db } = await seededDb();
  const c = db.select().from(t.categories).get()!;
  const p = db
    .insert(t.products)
    .values({ sku: "O-1", name: "Drip set", categoryId: c.id, unit: "pc", costPrice: 6000, hospitalPrice: 11000, pharmacyPrice: 10000, minStock: 0, hasExpiry: false })
    .returning()
    .get().id;
  const b = run(db, (tx) => {
    const x = tx.insert(t.batches).values({ productId: p, batchNo: "D1", qtyOnHand: 0, cost: 6000 }).returning().get();
    moveStock(tx, { batchId: x.id, qty: 20, reason: "opening" });
    return x.id;
  });
  const add = (name: string, type: "hospital" | "pharmacy") => run(db, (tx) => cus.createCustomer(tx, CustomerInput.parse({ name, type, location: "", phone: "", whatsapp: "", email: "" }))).id;
  const hospital = add("City Hospital", "hospital");
  const pharmacy = add("Care Pharmacy", "pharmacy");
  const walkIn = db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).get()!.id;
  const qty = () => db.select().from(t.batches).where(eq(t.batches.id, b)).get()!.qtyOnHand;
  const sell = (customerId: string, n: number, method: "cash" | "credit" = "credit", orderId: string | null = null) =>
    run(db, (tx) => sal.createSale(tx, SaleInput.parse({ customerId, lines: [{ productId: p, qty: String(n), unitPrice: "110", batchId: null }], discount: "", method, advance: "", note: "", orderId }), TODAY));
  return { db, p, b, hospital, pharmacy, walkIn, qty, sell };
}

const find = (db: Db, q: string) => sal.listBills(db, { q, filter: "all", page: 0 }, TODAY).rows;

describe("customer returns: back on the shelf or damaged", () => {
  it("damaged items are credited but written off, and count as a loss", async () => {
    const { db, p, hospital, qty, sell } = await shop();
    const s = sell(hospital, 5); // 5 × 110 = 550 on credit, cost 300
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s.id)).get()!;
    expect(qty()).toBe(15);
    const r = run(db, (tx) =>
      sal.createReturn(
        tx,
        ReturnInput.parse({ saleId: s.id, lines: [{ saleLineId: line.id, qty: "2", damaged: true }], refundMethod: "cash", note: "broken" }),
        TODAY,
      ),
    );
    expect(r.message).toContain("2 damaged written off");
    // Credited in full, but nothing goes back on sale.
    expect(cus.customerBalance(db, hospital)).toBe(55000 - 22000);
    expect(qty()).toBe(15);
    // The ledger shows it coming back and going out again.
    const led = productLedger(db, p)!;
    const of = (k: string) => led.rows.filter((x) => x.kind === k).map((x) => [x.qtyIn, x.qtyOut, x.ref]);
    expect(of("return")).toEqual([[2, 0, `Return on ${s.invoiceNo}`]]);
    expect(of("write_off")).toEqual([[0, 2, `Return on ${s.invoiceNo}`]]);
    // Sold for drops by 220; Bought for does NOT drop (the goods are lost): profit drops by 220.
    const rep1 = rep.buildReport(db, "daily", TODAY, TODAY);
    expect(rep1.summary).toMatchObject({ soldFor: 33000, boughtFor: 30000, profit: 3000 });
  });

  it("good items go back on the shelf and their cost comes off Bought for", async () => {
    const { db, hospital, qty, sell } = await shop();
    const s = sell(hospital, 5);
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s.id)).get()!;
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId: s.id, lines: [{ saleLineId: line.id, qty: "2" }], refundMethod: "cash", note: "" }), TODAY));
    expect(qty()).toBe(17);
    expect(rep.buildReport(db, "daily", TODAY, TODAY).summary).toMatchObject({ soldFor: 33000, boughtFor: 18000, profit: 15000 });
  });

  it("a damaged return does not bring a written-off batch back to life", async () => {
    const { db, b, hospital, sell } = await shop();
    const s = sell(hospital, 20);
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s.id)).get()!;
    db.update(t.batches).set({ status: "written_off" }).where(eq(t.batches.id, b)).run();
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId: s.id, lines: [{ saleLineId: line.id, qty: "1", damaged: true }], refundMethod: "cash", note: "" }), TODAY));
    expect(db.select().from(t.batches).where(eq(t.batches.id, b)).get()!.status).toBe("written_off");
  });

  it("the Returns page finds bills by number, customer or item, and lists returns with damaged units", async () => {
    const { db, hospital, pharmacy, sell } = await shop();
    const a = sell(hospital, 3);
    sell(pharmacy, 1);
    expect(find(db, a.invoiceNo).map((x) => x.id)).toEqual([a.id]);
    expect(find(db, "care ph").length).toBe(1);
    expect(find(db, "drip").length).toBe(2);
    expect(find(db, "100%").length).toBe(0); // % is a letter here, not a wildcard
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, a.id)).get()!;
    run(db, (tx) =>
      sal.createReturn(
        tx,
        ReturnInput.parse({ saleId: a.id, lines: [{ saleLineId: line.id, qty: "2", damaged: true }], refundMethod: "cash", note: "" }),
        TODAY,
      ),
    );
    expect(find(db, a.invoiceNo)[0]).toMatchObject({ items: 1, returned: 2 });
    expect(sal.listReturns(db, "")[0]).toMatchObject({ units: 2, damaged: 2, invoiceNo: a.invoiceNo });
    expect(sal.saleDetail(db, a.id)!.returns[0]!.damaged).toBe(2);
  });
});

describe("price list: only the customer's own price", () => {
  it("hospitals see the hospital price, everyone else the pharmacy price; cost is never in it", async () => {
    const { db, p } = await shop();
    const h = cat.priceList(db, "hospital", TODAY);
    const ph = cat.priceList(db, "pharmacy", TODAY);
    expect(h.items.find((i) => i.id === p)).toMatchObject({ price: 11000, inStock: true });
    expect(ph.items.find((i) => i.id === p)).toMatchObject({ price: 10000, inStock: true });
    const json = JSON.stringify(h);
    for (const secret of ["cost", "hospitalPrice", "pharmacyPrice", "stock\":", "qtyOnHand"]) expect(json).not.toContain(secret);
    const text = priceListText(ph, ph.items, "Care Pharmacy", (d) => d);
    expect(text).toContain("Drip set (pc): Rs 100");
    expect(text).not.toContain("Rs 60");
  });

  it("the Excel price list has one price column and no cost", async () => {
    const { db } = await shop();
    const v = cat.priceList(db, "hospital", TODAY);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await priceListWorkbook(v, v.items, "City Hospital")) as never);
    const ws = wb.getWorksheet("Price list")!;
    expect(ws.getRow(3).values).toEqual([undefined, "Category", "Item", "Code", "Unit", "Price", "Stock"]);
    const drip = ws.getRows(4, ws.rowCount - 3)!.find((r) => r.getCell(2).value === "Drip set")!;
    expect(drip.getCell(5).value).toBe(110);
  });
});

describe("customer screen orders", () => {
  const order = (lines: { productId: string; qty: number }[], name = "", note = "") => KioskOrderInput.parse({ name, note, lines });

  it("prices the order from the data file at the customer's price, and shows no stock counts", async () => {
    const { db, p, hospital } = await shop();
    const k = cat.kioskData(db, hospital, TODAY);
    expect(k.customer).toEqual({ name: "City Hospital", isWalkIn: false });
    expect(k.items.find((i) => i.id === p)).toMatchObject({ price: 11000, max: 20 });
    expect(JSON.stringify(k)).not.toContain("cost");
    const r = run(db, (tx) => cat.createOrder(tx, hospital, order([{ productId: p, qty: 3 }]), TODAY));
    expect(r.number).toBe(1);
    const w = cat.waitingOrders(db);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ number: 1, customer: "City Hospital", total: 33000 });
    expect(cat.waitingCount(db)).toBe(1);
  });

  it("an order moves no stock; saving the bill from it marks it billed, once", async () => {
    const { db, p, hospital, qty, sell } = await shop();
    run(db, (tx) => cat.createOrder(tx, hospital, order([{ productId: p, qty: 3 }]), TODAY));
    expect(qty()).toBe(20);
    const o = cat.waitingOrders(db)[0]!;
    const s = sell(hospital, 3, "credit", o.id);
    expect(qty()).toBe(17);
    const row = db.select().from(t.customerOrders).where(eq(t.customerOrders.id, o.id)).get()!;
    expect(row).toMatchObject({ status: "billed", saleId: s.id });
    expect(cat.waitingOrders(db)).toHaveLength(0);
    // The same order can't make a second bill, and that bill is not saved.
    expect(() => sell(hospital, 1, "credit", o.id)).toThrow(/already billed/);
    expect(qty()).toBe(17);
  });

  it("walk-in orders need a name; too many, unknown or out-of-stock items are refused", async () => {
    const { db, p, b } = await shop();
    expect(() => run(db, (tx) => cat.createOrder(tx, null, order([{ productId: p, qty: 1 }]), TODAY))).toThrow(/name/);
    expect(() => run(db, (tx) => cat.createOrder(tx, null, order([{ productId: p, qty: 21 }], "Ali"), TODAY))).toThrow(/only 20/);
    expect(() => run(db, (tx) => cat.createOrder(tx, null, order([{ productId: crypto.randomUUID(), qty: 1 }], "Ali"), TODAY))).toThrow(/no longer available/);
    expect(() =>
      run(db, (tx) =>
        cat.createOrder(
          tx,
          null,
          order(
            [
              { productId: p, qty: 1 },
              { productId: p, qty: 1 },
            ],
            "Ali",
          ),
          TODAY,
        ),
      ),
    ).toThrow(/twice/);
    db.update(t.batches).set({ status: "stopped" }).where(eq(t.batches.id, b)).run();
    expect(() => run(db, (tx) => cat.createOrder(tx, null, order([{ productId: p, qty: 1 }], "Ali"), TODAY))).toThrow(/no longer available/);
    expect(cat.kioskData(db, null, TODAY).items.some((i) => i.id === p)).toBe(false);
    expect(db.select().from(t.customerOrders).all()).toHaveLength(0);
  });

  it("a walk-in order shows the name; cancelling keeps it, and it can't be billed after", async () => {
    const { db, p, walkIn, sell } = await shop();
    run(db, (tx) => cat.createOrder(tx, null, order([{ productId: p, qty: 2 }], "Ali", "need today"), TODAY));
    const o = cat.waitingOrders(db)[0]!;
    expect(o).toMatchObject({ customer: "Ali (walk-in)", note: "need today", total: 20000 });
    run(db, (tx) => cat.cancelOrder(tx, o.id));
    expect(db.select().from(t.customerOrders).where(eq(t.customerOrders.id, o.id)).get()!.status).toBe("cancelled");
    expect(() => run(db, (tx) => cat.cancelOrder(tx, o.id))).toThrow(/already cancelled/);
    expect(() => sell(walkIn, 2, "cash", o.id)).toThrow(/cancelled/);
    // Numbers keep counting up.
    expect(run(db, (tx) => cat.createOrder(tx, null, order([{ productId: p, qty: 1 }], "Sara"), TODAY)).number).toBe(2);
  });
});
