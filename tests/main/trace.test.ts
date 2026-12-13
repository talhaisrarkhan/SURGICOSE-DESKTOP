import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as cus from "@main/services/customers";
import * as inv from "@main/services/inventory";
import * as sal from "@main/services/sales";
import * as trc from "@main/services/trace";
import { moveStock } from "@main/services/stock-moves";
import { code128Widths } from "@shared/code128";
import { CustomerInput, ReturnInput, SaleInput } from "@shared/schemas";
import { recallText } from "@shared/trace";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);

function product(db: Db, sku: string) {
  const cat = db.select().from(t.categories).get()!;
  return db
    .insert(t.products)
    .values({ sku, name: `Cannula ${sku}`, categoryId: cat.id, unit: "pc", costPrice: 2000, hospitalPrice: 4000, pharmacyPrice: 3500, minStock: 0, hasExpiry: true })
    .returning()
    .get().id;
}
function batch(db: Db, productId: string, batchNo: string, expiryDate: string | null, qty: number, from?: { supplierId: string; poId: string }) {
  return run(db, (tx) => {
    const b = tx
      .insert(t.batches)
      .values({ productId, batchNo, expiryDate, qtyOnHand: 0, cost: 2000, supplierId: from?.supplierId ?? null, purchaseOrderId: from?.poId ?? null })
      .returning()
      .get();
    moveStock(tx, { batchId: b.id, qty, reason: from ? "purchase" : "opening" });
    return b.id;
  });
}
function wholesaler(db: Db) {
  const s = db.insert(t.suppliers).values({ name: "Peshawar Medical Traders" }).returning().get();
  const po = db.insert(t.purchaseOrders).values({ number: "PO-7", supplierId: s.id, date: "2026-11-01", status: "received", billRef: "B-551", receivedDate: "2026-11-03" }).returning().get();
  return { supplierId: s.id, poId: po.id };
}
function customer(db: Db, name: string, whatsapp = "") {
  return run(db, (tx) => cus.createCustomer(tx, CustomerInput.parse({ name, type: "pharmacy", location: "", phone: "0992-111", whatsapp, email: "" }))).id;
}
function sell(db: Db, customerId: string, productId: string, qty: number, batchId: string) {
  const input = SaleInput.parse({ customerId, lines: [{ productId, qty: String(qty), unitPrice: "35", batchId }], discount: "", method: "credit", advance: "", note: "" });
  return run(db, (tx) => sal.createSale(tx, input, TODAY));
}

describe("batch trace", () => {
  it("shows the source, stock, and who received it net of returns, with a recall list", async () => {
    const { db } = await seededDb();
    const p = product(db, "CN22");
    const from = wholesaler(db);
    const b = batch(db, p, "L2291", "2028-03-01", 50, from);
    const a = customer(db, "Ayub Pharmacy", "0300-1112223");
    const k = customer(db, "Khan Medical");
    sell(db, a, p, 10, b);
    const s2 = sell(db, a, p, 5, b);
    const s3 = sell(db, k, p, 4, b);
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s3.id)).get()!;
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId: s3.id, lines: [{ saleLineId: line.id, qty: "1" }], refundMethod: "cash", note: "" }), TODAY));

    const tr = trc.traceBatch(db, b, TODAY);
    expect(tr.sources[0]).toMatchObject({ supplier: "Peshawar Medical Traders", poNumber: "PO-7", billRef: "B-551", date: "2026-11-03" });
    expect(tr).toMatchObject({ inStock: 32, sentOut: 18, status: "for_sale" });
    expect(tr.recipients.map((r) => [r.customer, r.qty, r.bills.length])).toEqual([
      ["Ayub Pharmacy", 15, 2],
      ["Khan Medical", 3, 1],
    ]);
    expect(tr.recipients[0]!.bills.at(-1)!.invoiceNo).toBe(s2.invoiceNo);
    const text = recallText(tr, "Sajjad Surgical Supply");
    expect(text).toContain("0300-1112223");
    expect(text).toContain("Sent out: 18 pc to 2 customers");
    expect(text).toContain("batch L2291, expiry 1 Mar 2028");
  });

  it("treats the same batch number of one product as one batch; stop and release cover all of it", async () => {
    const { db } = await seededDb();
    const p = product(db, "GRP");
    const b1 = batch(db, p, "X9", "2027-06-01", 5);
    const b2 = batch(db, p, "x9", "2027-06-01", 7);
    const other = batch(db, product(db, "OTH"), "X9", "2027-06-01", 3);
    let tr = trc.traceBatch(db, b2, TODAY);
    expect(tr.rows.map((r) => r.id).sort()).toEqual([b1, b2].sort());
    expect(tr.inStock).toBe(12);
    run(db, (tx) => inv.stopSale(tx, tr.stopId!));
    tr = trc.traceBatch(db, b1, TODAY);
    expect(tr).toMatchObject({ status: "stopped", stopId: null });
    expect(trc.traceHome(db).stopped.map((x) => x.id).sort()).toEqual([b1, b2].sort());
    expect(trc.traceBatch(db, other, TODAY).status).toBe("for_sale");
    run(db, (tx) => inv.releaseSale(tx, tr.releaseId!));
    expect(trc.traceBatch(db, b1, TODAY)).toMatchObject({ status: "for_sale", releaseId: null });
  });

  it("'Not recorded' batches are never grouped together", async () => {
    const { db } = await seededDb();
    const p = product(db, "NR");
    const a = batch(db, p, "Not recorded", null, 2);
    batch(db, p, "Not recorded", null, 3);
    expect(trc.traceBatch(db, a, TODAY).rows.map((r) => r.id)).toEqual([a]);
  });

  it("status reads expired, sold out and written off", async () => {
    const { db } = await seededDb();
    const p = product(db, "ST");
    const exp = batch(db, p, "E1", TODAY, 4);
    expect(trc.traceBatch(db, exp, TODAY).status).toBe("expired");
    run(db, (tx) => inv.writeOff(tx, exp));
    expect(trc.traceBatch(db, exp, TODAY).status).toBe("written_off");
    const out = batch(db, p, "S1", "2027-01-01", 1);
    sell(db, customer(db, "Buyer"), p, 1, out);
    expect(trc.traceBatch(db, out, TODAY).status).toBe("sold_out");
  });
});

describe("searching batches", () => {
  it("a scanned label finds its exact batch; text matches batch number, name or code", async () => {
    const { db } = await seededDb();
    const p = product(db, "SC-1");
    const b = batch(db, p, "AB12", "2027-01-01", 3);
    batch(db, p, "AB13", "2027-02-01", 3);
    expect(trc.searchBatches(db, "sc-1/ab12").map((r) => r.id)).toEqual([b]);
    expect(trc.searchBatches(db, "ab1").length).toBe(2);
    expect(trc.searchBatches(db, "AB12")[0]!.id).toBe(b);
    expect(trc.searchBatches(db, "Cannula SC").length).toBe(2);
    expect(trc.searchBatches(db, "100%_")).toEqual([]);
    expect(trc.searchBatches(db, "   ")).toEqual([]);
  });

  it("home lists in-stock batches earliest expiry first, no-expiry last", async () => {
    const { db } = await seededDb();
    const p = product(db, "HM");
    const none = batch(db, p, "N", null, 1);
    const late = batch(db, p, "L", "2029-01-01", 1);
    const soon = batch(db, p, "S", "2026-12-20", 1);
    const ids = trc.traceHome(db, 10_000).inStock.map((x) => x.id);
    expect(ids.indexOf(soon)).toBeLessThan(ids.indexOf(late));
    expect(ids.indexOf(late)).toBeLessThan(ids.indexOf(none));
  });
});

describe("labels", () => {
  it("one label per sellable batch with SKU/BATCHNO and the pharmacy price", async () => {
    const { db } = await seededDb();
    const p = product(db, "LB-9");
    const ok = batch(db, p, "G7", "2027-05-01", 4);
    batch(db, p, "OLD", TODAY, 4);
    const stopped = batch(db, p, "ST", "2027-05-01", 4);
    run(db, (tx) => inv.stopSale(tx, stopped));
    const labels = trc.labelBatches(db, TODAY, { productId: p });
    expect(labels).toEqual([{ id: ok, productName: "Cannula LB-9", batchNo: "G7", expiryDate: "2027-05-01", qtyOnHand: 4, price: 3500, code: "LB-9/G7" }]);
    expect(trc.labelBatches(db, TODAY, { batchId: ok }).map((l) => l.id)).toEqual([ok]);
    expect(code128Widths("LB-9/G7").length).toBeGreaterThan(20);
  });
});
