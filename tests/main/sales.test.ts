import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as cus from "@main/services/customers";
import * as inv from "@main/services/inventory";
import * as sal from "@main/services/sales";
import { moveStock } from "@main/services/stock-moves";
import { productLedger } from "@main/services/stock-queries";
import { CustomerInput, ReturnInput, SaleInput } from "@shared/schemas";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);

function product(db: Db, sku: string, price = 15000) {
  const cat = db.select().from(t.categories).get()!;
  return db
    .insert(t.products)
    .values({ sku, name: `Item ${sku}`, categoryId: cat.id, unit: "pc", costPrice: 10000, hospitalPrice: price + 1000, pharmacyPrice: price, minStock: 0, hasExpiry: true })
    .returning()
    .get().id;
}
function batch(db: Db, productId: string, batchNo: string, expiryDate: string | null, qty: number, cost = 10000) {
  return run(db, (tx) => {
    const b = tx.insert(t.batches).values({ productId, batchNo, expiryDate, qtyOnHand: 0, cost }).returning().get();
    moveStock(tx, { batchId: b.id, qty, reason: "opening" });
    return b.id;
  });
}
const qtyOf = (db: Db, id: string) => db.select().from(t.batches).where(eq(t.batches.id, id)).get()!.qtyOnHand;
const walkIn = (db: Db) => db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).get()!.id;
function customer(db: Db, name = "City Hospital", type: "hospital" | "pharmacy" = "hospital") {
  return run(db, (tx) => cus.createCustomer(tx, CustomerInput.parse({ name, type, location: "Abbottabad", phone: "", whatsapp: "", email: "", openingBalance: "0" }))).id;
}
type Line = { productId: string; qty: number; price: number; batchId?: string | null };
function sell(db: Db, customerId: string, lines: Line[], o: { method?: "cash" | "credit" | "bank"; discount?: string; advance?: string } = {}) {
  const input = SaleInput.parse({
    customerId,
    lines: lines.map((l) => ({ productId: l.productId, qty: String(l.qty), unitPrice: String(l.price), batchId: l.batchId ?? null })),
    discount: o.discount ?? "",
    method: o.method ?? "cash",
    advance: o.advance ?? "",
    note: "",
  });
  return run(db, (tx) => sal.createSale(tx, input, TODAY));
}
const linesOf = (db: Db, saleId: string) => db.select().from(t.saleLines).where(eq(t.saleLines.saleId, saleId)).orderBy(sql`rowid`).all();

describe("FEFO and the sale transaction", () => {
  it("takes the batch that expires first, skips expired and stopped, splits across batches, no-expiry last", async () => {
    const { db } = await seededDb();
    const p = product(db, "FEFO");
    const none = batch(db, p, "N", null, 10);
    const late = batch(db, p, "L", "2028-01-01", 3);
    const soon = batch(db, p, "S", "2027-02-01", 2);
    const expired = batch(db, p, "X", "2026-12-13", 50);
    const stopped = batch(db, p, "T", "2027-01-01", 50);
    run(db, (tx) => inv.stopSale(tx, stopped));
    const s = sell(db, walkIn(db), [{ productId: p, qty: 7, price: 150 }]);
    expect(linesOf(db, s.id).map((l) => [l.batchId, l.qty])).toEqual([
      [soon, 2],
      [late, 3],
      [none, 2],
    ]);
    expect([qtyOf(db, soon), qtyOf(db, late), qtyOf(db, none), qtyOf(db, expired), qtyOf(db, stopped)]).toEqual([0, 0, 8, 50, 50]);
    const moves = db.select().from(t.stockMoves).where(eq(t.stockMoves.refId, s.id)).all();
    expect(moves.map((m) => m.qty).sort()).toEqual([-2, -2, -3]);
    expect(moves.every((m) => m.reason === "sale" && m.refTable === "sales")).toBe(true);
  });

  it("a pinned line uses only its batch and claims it before FEFO lines", async () => {
    const { db } = await seededDb();
    const p = product(db, "PIN");
    const a = batch(db, p, "A", "2027-01-01", 5);
    const b = batch(db, p, "B", "2027-06-01", 5);
    const s = sell(db, walkIn(db), [
      { productId: p, qty: 6, price: 150 },
      { productId: p, qty: 2, price: 150, batchId: a },
    ]);
    // The pinned line takes 2 of A first; the FEFO line gets A's other 3, then 3 of B.
    expect(linesOf(db, s.id).map((l) => [l.batchId, l.qty])).toEqual([
      [a, 3],
      [b, 3],
      [a, 2],
    ]);
    expect(() => sell(db, walkIn(db), [{ productId: p, qty: 3, price: 150, batchId: a }])).toThrow(/only 0 pc left in the chosen batch/);
  });

  it("never lets stock go negative: a short bill saves nothing and keeps the invoice number", async () => {
    const { db } = await seededDb();
    const p = product(db, "SHORT");
    const a = batch(db, p, "A", "2027-01-01", 4);
    expect(() => sell(db, walkIn(db), [{ productId: p, qty: 5, price: 150 }])).toThrow(/only 4 pc can be sold/);
    expect(qtyOf(db, a)).toBe(4);
    expect(db.select().from(t.sales).all()).toHaveLength(0);
    const ok = sell(db, walkIn(db), [{ productId: p, qty: 4, price: 150 }]);
    expect(ok.invoiceNo).toBe("SSS-1001");
    expect(() => sell(db, walkIn(db), [{ productId: p, qty: 1, price: 150 }])).toThrow(/out of stock/);
  });

  it("invoice numbers are sequential with no gaps", async () => {
    const { db } = await seededDb();
    const p = product(db, "SEQ");
    batch(db, p, "A", null, 100);
    const nos = [1, 2, 3].map(() => sell(db, walkIn(db), [{ productId: p, qty: 1, price: 150 }]).invoiceNo);
    expect(nos).toEqual(["SSS-1001", "SSS-1002", "SSS-1003"]);
  });

  it("copies the batch cost; splits discount and tax across lines so they add up", async () => {
    const { db } = await seededDb();
    db.update(t.settings).set({ salesTaxEnabled: true, salesTaxRateBp: 1800 }).run();
    const p = product(db, "TAX");
    const q = product(db, "TAX2");
    batch(db, p, "A", null, 10, 7000);
    batch(db, q, "B", null, 10, 9000);
    const s = sell(
      db,
      walkIn(db),
      [
        { productId: p, qty: 3, price: 100 },
        { productId: q, qty: 1, price: 50.5 },
      ],
      { discount: "10" },
    );
    const sale = db.select().from(t.sales).where(eq(t.sales.id, s.id)).get()!;
    expect(sale).toMatchObject({ subtotal: 35050, discount: 1000, tax: 6129, total: 40179, paidAtSale: 40179 });
    const ls = linesOf(db, s.id);
    expect(ls.map((l) => l.unitCost)).toEqual([7000, 9000]);
    expect(ls.reduce((a, l) => a + l.lineDiscount, 0)).toBe(1000);
    expect(ls.reduce((a, l) => a + l.lineTax, 0)).toBe(6129);
  });

  it("refuses a discount above the bill and an empty bill", async () => {
    const { db } = await seededDb();
    const p = product(db, "DISC");
    batch(db, p, "A", null, 10);
    expect(() => sell(db, walkIn(db), [{ productId: p, qty: 1, price: 100 }], { discount: "101" })).toThrow(/discount is more/);
    expect(() => SaleInput.parse({ customerId: "x", lines: [], discount: "", method: "cash", advance: "", note: "" })).toThrow(/empty/);
  });
});

describe("credit", () => {
  it("the walk-in customer can't buy on credit", async () => {
    const { db } = await seededDb();
    const p = product(db, "WC");
    batch(db, p, "A", null, 10);
    expect(() => sell(db, walkIn(db), [{ productId: p, qty: 1, price: 100 }], { method: "credit" })).toThrow(/walk-in customer can't buy on credit/);
  });

  it("a credit sale adds total − advance to the balance", async () => {
    const { db } = await seededDb();
    const p = product(db, "CR");
    batch(db, p, "A", null, 10);
    const c = customer(db);
    sell(db, c, [{ productId: p, qty: 2, price: 500 }], { method: "credit", advance: "300" });
    expect(cus.customerBalance(db, c)).toBe(70000);
    expect(() => sell(db, c, [{ productId: p, qty: 1, price: 100 }], { method: "credit", advance: "101" })).toThrow(/advance is more/);
    expect(() => sell(db, c, [{ productId: p, qty: 1, price: 100 }], { method: "cash", advance: "1" })).toThrow(/only for credit/);
    const bill = sal.saleDetail(db, db.select().from(t.sales).get()!.id)!;
    expect(bill).toMatchObject({ paidAtSale: 30000, balance: 70000 });
  });
});

describe("customer returns", () => {
  async function setup() {
    const o = await seededDb();
    const p = product(o.db, "RET");
    const b = batch(o.db, p, "R1", "2027-05-01", 10);
    return { ...o, p, b };
  }
  const ret = (db: Db, saleId: string, lines: { saleLineId: string; qty: number }[]) =>
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId, refundMethod: "cash", note: "", lines: lines.map((l) => ({ saleLineId: l.saleLineId, qty: String(l.qty) })) }), TODAY));

  it("puts stock back in the same batch and refunds a walk-in customer in cash", async () => {
    const { db, p, b } = await setup();
    const s = sell(db, walkIn(db), [{ productId: p, qty: 3, price: 100 }]);
    const [line] = linesOf(db, s.id);
    const r = ret(db, s.id, [{ saleLineId: line!.id, qty: 2 }]);
    expect(r).toMatchObject({ total: 20000, cash: 20000 });
    expect(r.message).toMatch(/Give back Rs 200/);
    expect(qtyOf(db, b)).toBe(9);
    expect(productLedger(db, p)!.rows.find((r) => r.kind === "return")).toMatchObject({ kind: "return", qtyIn: 2, ref: `Return on ${s.invoiceNo}`, to: `/bills/${s.id}` });
    expect(sal.saleDetail(db, s.id)!.lines[0]!.returned).toBe(2);
  });

  it("can't return more than sold minus already returned; the full return refunds exactly", async () => {
    const { db, p } = await setup();
    const s = sell(db, walkIn(db), [{ productId: p, qty: 3, price: 33.33 }], { discount: "0.01" });
    const [line] = linesOf(db, s.id);
    expect(() => ret(db, s.id, [{ saleLineId: line!.id, qty: 4 }])).toThrow(/only 3 can still be returned/);
    ret(db, s.id, [{ saleLineId: line!.id, qty: 1 }]);
    ret(db, s.id, [{ saleLineId: line!.id, qty: 2 }]);
    expect(() => ret(db, s.id, [{ saleLineId: line!.id, qty: 1 }])).toThrow(/already returned in full/);
    const total = db.all<{ s: number }>(sql`select sum(total) as s from returns`)[0]!.s;
    expect(total).toBe(sal.saleDetail(db, s.id)!.total);
  });

  it("for a credit customer it lowers the balance, with no cash refund", async () => {
    const { db, p } = await setup();
    const c = customer(db, "Shifa Pharmacy", "pharmacy");
    const s = sell(db, c, [{ productId: p, qty: 4, price: 250 }], { method: "credit" });
    const [line] = linesOf(db, s.id);
    const r = ret(db, s.id, [{ saleLineId: line!.id, qty: 1 }]);
    expect(r).toMatchObject({ total: 25000, cash: 0 });
    expect(cus.customerBalance(db, c)).toBe(75000);
  });

  it("returned units bring a written-off batch back; a stopped batch stays stopped", async () => {
    const { db, p, b } = await setup();
    const s = sell(db, walkIn(db), [{ productId: p, qty: 2, price: 100 }]);
    const [line] = linesOf(db, s.id);
    run(db, (tx) => inv.writeOff(tx, b));
    ret(db, s.id, [{ saleLineId: line!.id, qty: 1 }]);
    expect(db.select().from(t.batches).where(eq(t.batches.id, b)).get()).toMatchObject({ status: "ok", qtyOnHand: 1 });
    run(db, (tx) => inv.stopSale(tx, b));
    ret(db, s.id, [{ saleLineId: line!.id, qty: 1 }]);
    expect(db.select().from(t.batches).where(eq(t.batches.id, b)).get()).toMatchObject({ status: "stopped", qtyOnHand: 2 });
  });
});

describe("POS data", () => {
  it("lists products, stocked batches, the walk-in customer first, and tax only when on", async () => {
    const { db } = await seededDb();
    customer(db, "Aaa Hospital");
    const d = sal.posData(db, TODAY);
    expect(d.products).toHaveLength(106);
    expect(d.customers[0]!.isWalkIn).toBe(true);
    expect(d.customers[1]!.name).toBe("Aaa Hospital");
    expect(d.taxBp).toBeNull();
    expect(d.batches.every((b) => b.qtyOnHand > 0)).toBe(true);
  });
});
