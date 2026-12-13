import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as inv from "@main/services/inventory";
import * as pur from "@main/services/purchases";
import { productLedger } from "@main/services/stock-queries";
import { supplierBalances } from "@main/services/suppliers";
import { MoneyInput, NewPoInput, ReceiveInput, SupplierInput, SupplierReturnInput } from "@shared/schemas";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
const run = <T>(db: Db, fn: (tx: Parameters<Parameters<Db["transaction"]>[0]>[0]) => T) => db.transaction(fn);

function newSupplier(db: Db, name = "Test Traders", opening = "0") {
  return run(db, (tx) => pur.createSupplier(tx, SupplierInput.parse({ name, address: "", phone: "", openingBalance: opening }))).id;
}
const owed = (db: Db, id: string) => pur.supplierBalance(db, id);
const card = (db: Db, id: string, today = TODAY) => pur.listSuppliers(db, today).find((s) => s.id === id)!;
const money = (supplierId: string, amount: string, date = TODAY) => MoneyInput.parse({ supplierId, amount, method: "cash", date, note: "" });

/** Orders `lines` from the supplier and receives them all on `date`. Returns the PO id. */
function buy(db: Db, supplierId: string, lines: { productId: string; qty: number; rate: number; expiry?: string; mfg?: string; batchNo?: string }[], date = TODAY) {
  const po = run(db, (tx) =>
    pur.createPurchaseOrder(tx, NewPoInput.parse({ supplierId, date, lines: lines.map((l) => ({ productId: l.productId, qty: String(l.qty), rate: String(l.rate) })) }), TODAY),
  );
  const d = pur.purchaseOrderDetail(db, po.id)!;
  const byProduct = new Map(lines.map((l) => [l.productId, l]));
  const r = run(db, (tx) =>
    pur.receivePurchaseOrder(
      tx,
      ReceiveInput.parse({
        id: po.id,
        billRef: "B-1",
        date,
        lines: d.lines.map((x) => {
          const l = byProduct.get(x.productId)!;
          return { lineId: x.id, qtyReceived: String(l.qty), rate: String(l.rate), batchNo: l.batchNo ?? "", mfgDate: l.mfg ?? "", expiryDate: l.expiry ?? "" };
        }),
      }),
      TODAY,
    ),
  );
  return { ...r, id: po.id };
}

function product(db: Db, sku: string, over: { hasExpiry?: boolean; estimate?: boolean; cost?: number; price?: number } = {}) {
  const cat = db.select().from(t.categories).get()!;
  return db
    .insert(t.products)
    .values({
      sku,
      name: `Item ${sku}`,
      categoryId: cat.id,
      unit: "pc",
      costPrice: over.cost ?? 10000,
      hospitalPrice: over.price ?? 11500,
      pharmacyPrice: over.price ?? 11500,
      minStock: 0,
      hasExpiry: over.hasExpiry ?? false,
      priceIsEstimate: over.estimate ?? false,
    })
    .returning()
    .get().id;
}

describe("wholesaler balance", () => {
  it("matches the seed and the dashboard query", async () => {
    const { db } = await seededDb();
    const all = pur.listSuppliers(db, TODAY);
    const dash = new Map(supplierBalances(db).map((s) => [s.id, s.owed]));
    for (const s of all) expect(s.owed).toBe(dash.get(s.id));
    expect(all.find((s) => s.name.startsWith("A One"))!.owed).toBe(116154000);
  });

  it("adds received bills; returns, payments and refunds follow the brief's formula", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db, "Formula", "500");
    const p = product(db, "F1");
    buy(db, s, [{ productId: p, qty: 10, rate: 100 }]);
    expect(owed(db, s)).toBe(50000 + 100000);
    run(db, (tx) => pur.paySupplier(tx, money(s, "1600"), TODAY)); // 100 more than owed: an advance
    expect(owed(db, s)).toBe(-10000);
    expect(card(db, s).owed).toBe(-10000);
    run(db, (tx) => pur.receiveSupplierRefund(tx, money(s, "40"), TODAY));
    expect(owed(db, s)).toBe(-6000);
  });

  it("a refund is only possible when they owe you, and capped at that", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    expect(() => run(db, (tx) => pur.receiveSupplierRefund(tx, money(s, "1"), TODAY))).toThrow(/doesn't owe you/);
    run(db, (tx) => pur.paySupplier(tx, money(s, "300"), TODAY));
    expect(() => run(db, (tx) => pur.receiveSupplierRefund(tx, money(s, "300.01"), TODAY))).toThrow(/only owe you Rs 300/);
    const r = run(db, (tx) => pur.receiveSupplierRefund(tx, money(s, "300"), TODAY));
    expect(r.message).not.toMatch(/still owe/);
    expect(owed(db, s)).toBe(0);
    expect(db.select().from(t.supplierRefunds).all()).toHaveLength(1);
  });

  it("an advance is used up by the next bill", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const p = product(db, "ADV");
    const r = run(db, (tx) => pur.paySupplier(tx, money(s, "1000"), TODAY));
    expect(r.message).toMatch(/They now owe you Rs 1,000/);
    buy(db, s, [{ productId: p, qty: 3, rate: 500 }]); // Rs 1,500 bill
    expect(owed(db, s)).toBe(50000);
    expect(card(db, s).ageing).toEqual({ d0to30: 50000, d31to60: 0, over60: 0 });
  });

  it("ageing clears the oldest bills first; a positive opening balance is over 60 days", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db, "Ageing", "200");
    const p = product(db, "AG");
    buy(db, s, [{ productId: p, qty: 1, rate: 1000 }], "2026-09-01"); // 103 days old
    buy(db, s, [{ productId: p, qty: 1, rate: 2000 }], "2026-10-25"); // 49 days old
    buy(db, s, [{ productId: p, qty: 1, rate: 4000 }], "2026-12-10"); // 3 days old
    expect(card(db, s).ageing).toEqual({ d0to30: 400000, d31to60: 200000, over60: 120000 });
    run(db, (tx) => pur.paySupplier(tx, money(s, "1500"), TODAY)); // clears opening 200 + 1000 bill + 300 of the next
    expect(card(db, s).ageing).toEqual({ d0to30: 400000, d31to60: 170000, over60: 0 });
    expect(card(db, s).owed).toBe(570000);
  });

  it("deleting is soft: the dues still count, and restore brings them back", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db, "Gone", "100");
    run(db, (tx) => pur.deleteSupplier(tx, s));
    expect(card(db, s)).toMatchObject({ deleted: true, owed: 10000 });
    newSupplier(db, "Gone"); // the name is free while deleted
    expect(() => run(db, (tx) => pur.restoreSupplier(tx, s))).toThrow(/already exists/);
  });

  it("a duplicate name is refused, ignoring case", async () => {
    const { db } = await seededDb();
    newSupplier(db, "Same Name");
    expect(() => newSupplier(db, "same name")).toThrow(/already exists/);
  });

  it("future dates are refused for payments", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    expect(() => run(db, (tx) => pur.paySupplier(tx, money(s, "1", "2026-12-14"), TODAY))).toThrow(/future/);
  });
});

describe("purchase orders", () => {
  it("numbers are sequential with no gaps, even after a failed order", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const p = product(db, "SEQ");
    const mk = (lines: { productId: string; qty: string; rate: string }[]) => run(db, (tx) => pur.createPurchaseOrder(tx, NewPoInput.parse({ supplierId: s, date: TODAY, lines }), TODAY));
    const a = mk([{ productId: p, qty: "1", rate: "1" }]);
    expect(() =>
      mk([
        { productId: p, qty: "1", rate: "1" },
        { productId: p, qty: "2", rate: "1" },
      ]),
    ).toThrow(/twice/);
    expect(() => mk([])).toThrow(/at least one/);
    const b = mk([{ productId: p, qty: "1", rate: "1" }]);
    const num = (id: string) => pur.purchaseOrderDetail(db, id)!.number;
    expect([num(a.id), num(b.id)]).toEqual(["PO-6", "PO-7"]);
  });

  it("receiving creates batches with purchase moves, and is refused twice", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const p = product(db, "RCV", { hasExpiry: true });
    const r = buy(db, s, [{ productId: p, qty: 12, rate: 150, batchNo: "LX1", mfg: "2026-06-01", expiry: "2028-06-01" }]);
    const b = db.select().from(t.batches).where(eq(t.batches.productId, p)).get()!;
    expect(b).toMatchObject({ batchNo: "LX1", mfgDate: "2026-06-01", expiryDate: "2028-06-01", qtyOnHand: 12, cost: 15000, supplierId: s, purchaseOrderId: r.id });
    expect(db.select().from(t.stockMoves).where(eq(t.stockMoves.batchId, b.id)).all()).toMatchObject([{ qty: 12, reason: "purchase", refTable: "purchase_orders" }]);
    expect(pur.purchaseOrderDetail(db, r.id)).toMatchObject({ status: "received", receivedDate: TODAY, billRef: "B-1", total: 180000 });
    const d = pur.purchaseOrderDetail(db, r.id)!;
    expect(() =>
      run(db, (tx) =>
        pur.receivePurchaseOrder(tx, ReceiveInput.parse({ id: r.id, billRef: "", date: TODAY, lines: d.lines.map((l) => ({ lineId: l.id, qtyReceived: "1", rate: "1", batchNo: "", mfgDate: "", expiryDate: "" })) }), TODAY),
      ),
    ).toThrow(/already received/);
  });

  it("refuses missing, past or back-to-front dates on expiring products, and nothing received", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const p = product(db, "DT", { hasExpiry: true });
    const po = run(db, (tx) => pur.createPurchaseOrder(tx, NewPoInput.parse({ supplierId: s, date: TODAY, lines: [{ productId: p, qty: "5", rate: "10" }] }), TODAY));
    const lineId = pur.purchaseOrderDetail(db, po.id)!.lines[0].id;
    const rec = (l: Partial<{ qtyReceived: string; mfgDate: string; expiryDate: string }>) =>
      run(db, (tx) => pur.receivePurchaseOrder(tx, ReceiveInput.parse({ id: po.id, billRef: "", date: TODAY, lines: [{ lineId, qtyReceived: "5", rate: "10", batchNo: "", mfgDate: "2026-01-01", expiryDate: "2027-01-01", ...l }] }), TODAY));
    expect(() => rec({ expiryDate: "" })).toThrow(/enter the expiry/);
    expect(() => rec({ mfgDate: "" })).toThrow(/made-on/);
    expect(() => rec({ expiryDate: "2026-12-13" })).toThrow(/already passed/);
    expect(() => rec({ mfgDate: "2027-02-01", expiryDate: "2027-01-01" })).toThrow(/can't be in the future/);
    expect(() => rec({ mfgDate: "2026-12-01", expiryDate: "2026-11-30" })).toThrow();
    expect(() => rec({ qtyReceived: "0" })).toThrow(/Nothing was received/);
    expect(db.select().from(t.batches).where(eq(t.batches.productId, p)).all()).toHaveLength(0);
    expect(pur.purchaseOrderDetail(db, po.id)!.status).toBe("ordered");
  });

  it("receive sets cost to the latest rate; sale prices stay, estimates are recalculated", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const fixed = product(db, "FIX", { cost: 10000, price: 15000 });
    const est = product(db, "EST", { cost: 10000, price: 11500, estimate: true });
    buy(db, s, [
      { productId: fixed, qty: 1, rate: 120 },
      { productId: est, qty: 1, rate: 120 },
    ]);
    const get = (id: string) => db.select().from(t.products).where(eq(t.products.id, id)).get()!;
    expect(get(fixed)).toMatchObject({ costPrice: 12000, hospitalPrice: 15000, pharmacyPrice: 15000 });
    expect(get(est)).toMatchObject({ costPrice: 12000, hospitalPrice: 13800, pharmacyPrice: 13800, priceIsEstimate: true });
    const audits = db.select().from(t.auditLog).where(eq(t.auditLog.action, "product.price_change")).all();
    expect(audits).toHaveLength(2);
  });

  it("the same rate changes nothing; a cost above a sale price is flagged by name", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const same = product(db, "SAME", { cost: 10000, price: 15000 });
    const dear = product(db, "DEAR", { cost: 10000, price: 15000 });
    const before = db.select().from(t.auditLog).where(eq(t.auditLog.action, "product.price_change")).all().length;
    const r = buy(db, s, [
      { productId: same, qty: 1, rate: 100 },
      { productId: dear, qty: 1, rate: 160 },
    ]);
    expect(db.select().from(t.auditLog).where(eq(t.auditLog.action, "product.price_change")).all().length).toBe(before + 1);
    expect(r.costChanges).toEqual([{ productId: dear, name: "Item DEAR", from: 10000, to: 16000, belowSale: true }]);
    expect(r.warn).toBe(true);
    expect(r.message).toMatch(/Check the sale price of Item DEAR: it is now below cost/);
  });

  it("an open order adds nothing to what is owed; only received totals count", async () => {
    const { db } = await seededDb();
    const s = newSupplier(db);
    const p = product(db, "OPEN");
    run(db, (tx) => pur.createPurchaseOrder(tx, NewPoInput.parse({ supplierId: s, date: TODAY, lines: [{ productId: p, qty: "10", rate: "100" }] }), TODAY));
    expect(card(db, s)).toMatchObject({ owed: 0, openOrders: 1 });
  });

  it("low-stock suggestions order twice the minimum", async () => {
    const { db } = await seededDb();
    const p = product(db, "LOW");
    db.update(t.products).set({ minStock: 7 }).where(eq(t.products.id, p)).run();
    const sug = pur.lowStockSuggestions(db, TODAY).find((x) => x.productId === p)!;
    expect(sug).toMatchObject({ qty: 14, inStock: 0, rate: 10000 });
  });
});

describe("return stock to a wholesaler", () => {
  async function setup() {
    const o = await seededDb();
    const s = newSupplier(o.db, "Returns Co");
    const p = product(o.db, "RET", { hasExpiry: true });
    buy(o.db, s, [{ productId: p, qty: 10, rate: 200, batchNo: "R1", mfg: "2026-01-01", expiry: "2027-12-01" }]);
    const b = o.db.select().from(t.batches).where(eq(t.batches.productId, p)).get()!;
    return { ...o, s, p, b };
  }
  const input = (supplierId: string, lines: { batchId: string; qty: number }[], date = TODAY) =>
    SupplierReturnInput.parse({ supplierId, date, note: "Damaged", lines: lines.map((l) => ({ batchId: l.batchId, qty: String(l.qty) })) });

  it("takes stock out and lowers what you owe by qty × batch cost; neither profit nor cash change", async () => {
    const { db, s, p, b } = await setup();
    expect(owed(db, s)).toBe(200000);
    const r = run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 4 }]), TODAY));
    expect(r).toMatchObject({ units: 4, total: 80000, owedAfter: 120000 });
    expect(db.select().from(t.batches).where(eq(t.batches.id, b.id)).get()!.qtyOnHand).toBe(6);
    expect(db.select().from(t.payments).where(eq(t.payments.supplierId, s)).all()).toHaveLength(0);
    const ledger = productLedger(db, p)!.rows;
    expect(ledger.at(-1)).toMatchObject({ kind: "supplier_return", qtyOut: 4, party: "Returns Co", balance: 6 });
    expect(pur.listSupplierReturns(db)[0]).toMatchObject({ supplierName: "Returns Co", units: 4, total: 80000, note: "Damaged" });
  });

  it("after paying in full, a return means they owe you", async () => {
    const { db, s, b } = await setup();
    run(db, (tx) => pur.paySupplier(tx, money(s, "2000"), TODAY));
    const r = run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 10 }]), TODAY));
    expect(r.owedAfter).toBe(-200000);
    expect(r.message).toMatch(/They owe you Rs 2,000/);
  });

  it("refuses more than in stock, another wholesaler's batch, a written-off batch and a future date", async () => {
    const { db, s, b } = await setup();
    expect(() => run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 11 }]), TODAY))).toThrow(/only 10 in stock/);
    const other = newSupplier(db, "Other");
    expect(() => run(db, (tx) => pur.returnToSupplier(tx, input(other, [{ batchId: b.id, qty: 1 }]), TODAY))).toThrow(/did not come from Other/);
    expect(() => run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 1 }], "2026-12-14"), TODAY))).toThrow(/future/);
    expect(() => run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 0 }]), TODAY))).toThrow(/at least one/);
    run(db, (tx) => inv.writeOff(tx, b.id));
    expect(pur.returnableBatches(db, s)).toHaveLength(0);
    expect(db.select().from(t.supplierReturns).all()).toHaveLength(0);
  });

  it("stopped batches can be sent back and are listed", async () => {
    const { db, s, b } = await setup();
    run(db, (tx) => inv.stopSale(tx, b.id));
    expect(pur.returnableBatches(db, s)).toMatchObject([{ id: b.id, status: "stopped", poNumber: "PO-6" }]);
    run(db, (tx) => pur.returnToSupplier(tx, input(s, [{ batchId: b.id, qty: 10 }]), TODAY));
    expect(db.all<{ n: number }>(sql`select count(*) as n from supplier_return_lines`)[0].n).toBe(1);
  });
});
