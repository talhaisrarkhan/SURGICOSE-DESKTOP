import { describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import sharp from "sharp";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as inv from "@main/services/inventory";
import { processImage } from "@main/services/images";
import { activeCategories, highDemand, loadInventory, productDetail, productImage, productLedger, unitsInUse } from "@main/services/stock-queries";
import { moveStock } from "@main/services/stock-moves";
import { CategoriesInput, EditProductInput, NewProductInput } from "@shared/schemas";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";

const audits = (db: Db, action: string) => db.select().from(t.auditLog).where(eq(t.auditLog.action, action)).all();
const catId = (db: Db) => db.select().from(t.categories).get()!.id;

function newProduct(db: Db, over: Partial<NewProductInput> = {}) {
  const i = NewProductInput.parse({
    name: "Test gauze",
    sku: "TG-1",
    categoryId: catId(db),
    unit: "pc",
    unitOther: "",
    cost: "100",
    hospital: "",
    pharmacy: "",
    minStock: "5",
    qty: "20",
    batchNo: "",
    expiryDate: "",
    ...over,
  });
  return db.transaction((tx) => inv.createProduct(tx, i, TODAY));
}

const editInput = (db: Db, id: string, over: Partial<EditProductInput> = {}) => {
  const p = db.select().from(t.products).where(eq(t.products.id, id)).get()!;
  return EditProductInput.parse({
    id,
    name: p.name,
    sku: p.sku,
    categoryId: p.categoryId,
    unit: p.unit,
    unitOther: "",
    cost: String(p.costPrice / 100),
    hospital: String(p.hospitalPrice / 100),
    pharmacy: String(p.pharmacyPrice / 100),
    minStock: String(p.minStock),
    batchNo: "",
    expiryDate: "",
    ...over,
  });
};

function addBatch(db: Db, productId: string, b: { batchNo: string; expiryDate: string | null; qty: number; cost?: number }) {
  return db.transaction((tx) => {
    const row = tx
      .insert(t.batches)
      .values({ productId, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyOnHand: 0, cost: b.cost ?? 10000 })
      .returning()
      .get();
    moveStock(tx, { batchId: row.id, qty: b.qty, reason: "opening", refTable: "products", refId: productId });
    return row.id;
  });
}

describe("product form", () => {
  it("adds a product with its stock as one opening batch, prices defaulting to cost + 15%", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { cost: "99.50", batchNo: "L1", expiryDate: "2027-06-30" });
    const p = db.select().from(t.products).where(eq(t.products.id, r.id)).get()!;
    expect(p).toMatchObject({ costPrice: 9950, hospitalPrice: 11400, pharmacyPrice: 11400, hasExpiry: true, priceIsEstimate: false });
    const bs = db.select().from(t.batches).where(eq(t.batches.productId, r.id)).all();
    expect(bs).toHaveLength(1);
    expect(bs[0]).toMatchObject({ batchNo: "L1", expiryDate: "2027-06-30", qtyOnHand: 20, cost: 9950 });
    const moves = db.select().from(t.stockMoves).where(eq(t.stockMoves.batchId, bs[0].id)).all();
    expect(moves).toMatchObject([{ qty: 20, reason: "opening" }]);
    expect(audits(db, "product.create")).toHaveLength(1);
    expect(r.expiredStock).toBe(false);
  });

  it("no stock means no batch, empty batch no. is 'Not recorded', and empty expiry means no expiry", async () => {
    const { db } = await seededDb();
    const none = newProduct(db, { sku: "A", qty: "" });
    expect(db.select().from(t.batches).where(eq(t.batches.productId, none.id)).all()).toHaveLength(0);
    const some = newProduct(db, { sku: "B" });
    expect(db.select().from(t.batches).where(eq(t.batches.productId, some.id)).get()).toMatchObject({ batchNo: "Not recorded", expiryDate: null });
    expect(db.select().from(t.products).where(eq(t.products.id, some.id)).get()!.hasExpiry).toBe(false);
  });

  it("refuses a code already used, ignoring case, including a deleted product's code", async () => {
    const { db } = await seededDb();
    newProduct(db, { sku: "ABC-9", qty: "" });
    expect(() => newProduct(db, { sku: "abc-9" })).toThrow(/already used/);
    const p = newProduct(db, { sku: "GONE", qty: "" });
    db.transaction((tx) => inv.deleteProduct(tx, p.id));
    expect(() => newProduct(db, { sku: "gone" })).toThrow(/product you deleted/);
  });

  it("warns when the expiry date is already past (the stock saves, but is blocked)", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { expiryDate: "2026-12-13" });
    expect(r.expiredStock).toBe(true);
    expect(r.message).toMatch(/blocked/);
    const row = loadInventory(db, TODAY).rows.find((x) => x.id === r.id)!;
    expect(row.inStock).toBe(0);
    expect(loadInventory(db, TODAY).expired.some((b) => b.productId === r.id)).toBe(true);
  });

  it("other unit: the typed unit is saved, and it shows in the units in use", async () => {
    const { db } = await seededDb();
    expect(() => NewProductInput.parse({ name: "x", sku: "x", categoryId: "c", unit: "__other", unitOther: "", cost: "1", hospital: "", pharmacy: "", minStock: "", qty: "", batchNo: "", expiryDate: "" })).toThrow(/Type the unit/);
    const r = newProduct(db, { unit: "__other", unitOther: "box of 50" });
    expect(db.select().from(t.products).where(eq(t.products.id, r.id)).get()!.unit).toBe("box of 50");
    expect(unitsInUse(db)).toContain("box of 50");
  });

  it("validates typed numbers and dates", () => {
    const base = { name: "x", sku: "x", categoryId: "c", unit: "pc", unitOther: "", cost: "1", hospital: "", pharmacy: "", minStock: "", qty: "", batchNo: "", expiryDate: "" };
    expect(() => NewProductInput.parse({ ...base, cost: "12.345" })).toThrow(/Cost/);
    expect(() => NewProductInput.parse({ ...base, qty: "2.5" })).toThrow(/whole number/);
    expect(() => NewProductInput.parse({ ...base, expiryDate: "2026-02-30" })).toThrow(/real date/);
    expect(() => NewProductInput.parse({ ...base, sku: "A B" })).toThrow(/spaces/);
    expect(NewProductInput.parse({ ...base, hospital: "1,250" }).hospital).toBe(125000);
  });

  it("editing clears the estimate flag and audits price changes", async () => {
    const { db } = await seededDb();
    const p = db.select().from(t.products).where(eq(t.products.priceIsEstimate, true)).get()!;
    const r = db.transaction((tx) => inv.updateProduct(tx, editInput(db, p.id, { hospital: "5000" }), TODAY));
    expect(r.changed).toBe(true);
    const after = db.select().from(t.products).where(eq(t.products.id, p.id)).get()!;
    expect(after).toMatchObject({ priceIsEstimate: false, hospitalPrice: 500000 });
    const a = audits(db, "product.price_change");
    expect(a).toHaveLength(1);
    expect(JSON.parse(a[0].after!)).toMatchObject({ hospitalPrice: 500000, priceIsEstimate: false });
  });

  it("an empty sale price keeps the one it has, even when the cost changes", async () => {
    const { db } = await seededDb();
    const p = db.select().from(t.products).where(eq(t.products.priceIsEstimate, true)).get()!;
    db.transaction((tx) => inv.updateProduct(tx, editInput(db, p.id, { cost: "9999", hospital: "", pharmacy: "" }), TODAY));
    const after = db.select().from(t.products).where(eq(t.products.id, p.id)).get()!;
    expect(after).toMatchObject({ costPrice: 999900, hospitalPrice: p.hospitalPrice, pharmacyPrice: p.pharmacyPrice, priceIsEstimate: true });
  });

  it("a name-only edit is audited as product.update, and saving twice changes nothing", async () => {
    const { db } = await seededDb();
    const r0 = newProduct(db, { qty: "" });
    db.transaction((tx) => inv.updateProduct(tx, editInput(db, r0.id, { name: "Renamed" }), TODAY));
    expect(audits(db, "product.update")).toHaveLength(1);
    const again = db.transaction((tx) => inv.updateProduct(tx, editInput(db, r0.id), TODAY));
    expect(again).toMatchObject({ changed: false, message: "Nothing changed" });
  });

  it("a product with no stock gets its stock in hand on edit as one opening batch; with stock it is refused", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "", cost: "60" });
    db.transaction((tx) => inv.updateProduct(tx, editInput(db, r.id, { qty: "12", batchNo: "OP1", expiryDate: "2028-06-30" }), TODAY));
    const bs = db.select().from(t.batches).where(eq(t.batches.productId, r.id)).all();
    expect(bs).toHaveLength(1);
    expect(bs[0]).toMatchObject({ batchNo: "OP1", expiryDate: "2028-06-30", qtyOnHand: 12, cost: 6000, supplierId: null, status: "ok" });
    const moves = db.select().from(t.stockMoves).where(eq(t.stockMoves.batchId, bs[0]!.id)).all();
    expect(moves.map((m) => [m.reason, m.qty])).toEqual([["opening", 12]]);
    expect(audits(db, "stock.opening")).toHaveLength(1);
    expect(() => db.transaction((tx) => inv.updateProduct(tx, editInput(db, r.id, { qty: "5" }), TODAY))).toThrow(/already has stock/);
    expect(db.select().from(t.batches).where(eq(t.batches.productId, r.id)).all()).toHaveLength(1);
  });

  it("a batch no. or expiry on edit is set on all sellable stock only; empty leaves batches unchanged", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "" });
    const a = addBatch(db, r.id, { batchNo: "A1", expiryDate: "2027-01-01", qty: 5 });
    const b = addBatch(db, r.id, { batchNo: "B1", expiryDate: "2027-03-01", qty: 5 });
    const stopped = addBatch(db, r.id, { batchNo: "S1", expiryDate: "2027-05-01", qty: 5 });
    db.transaction((tx) => inv.stopSale(tx, stopped));

    db.transaction((tx) => inv.updateProduct(tx, editInput(db, r.id), TODAY));
    const get = (id: string) => db.select().from(t.batches).where(eq(t.batches.id, id)).get()!;
    expect(get(a).batchNo).toBe("A1");

    db.transaction((tx) => inv.updateProduct(tx, editInput(db, r.id, { batchNo: "NEW", expiryDate: "2028-01-01" }), TODAY));
    expect(get(a)).toMatchObject({ batchNo: "NEW", expiryDate: "2028-01-01" });
    expect(get(b)).toMatchObject({ batchNo: "NEW", expiryDate: "2028-01-01" });
    expect(get(stopped)).toMatchObject({ batchNo: "S1", expiryDate: "2027-05-01" });
    expect(audits(db, "batch.bulk_update")).toHaveLength(1);
  });

  it("delete is soft, stock or not, and the history stays", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "3" });
    db.transaction((tx) => inv.deleteProduct(tx, r.id));
    expect(db.select().from(t.products).where(eq(t.products.id, r.id)).get()!.deletedAt).toBeTruthy();
    expect(loadInventory(db, TODAY).rows.some((x) => x.id === r.id)).toBe(false);
    expect(productLedger(db, r.id)!.rows).toHaveLength(1); // the history stays
    expect(audits(db, "product.delete")).toHaveLength(1);
  });
});

describe("categories", () => {
  it("renames and adds in one save; duplicate names are refused", async () => {
    const { db } = await seededDb();
    const cats = activeCategories(db);
    const rows = CategoriesInput.parse([...cats.map((c, i) => ({ id: c.id, name: i === 0 ? "Dressings" : c.name })), { name: "Sutures" }]);
    const r = db.transaction((tx) => inv.saveCategories(tx, rows));
    expect(r.changed).toBe(2);
    const after = activeCategories(db);
    expect(after.map((c) => c.name)).toContain("Sutures");
    expect(after[0].name).toBe("Dressings");
    expect(after[0].products).toBe(cats[0].products);
    expect(() => db.transaction((tx) => inv.saveCategories(tx, [...after.map((c) => ({ id: c.id, name: c.name })), { name: "sutures" }]))).toThrow(/Two categories/);
  });

  it("deleting moves its products, and the last category can't be deleted", async () => {
    const { db } = await seededDb();
    const [a, b] = activeCategories(db);
    expect(a.products).toBeGreaterThan(0);
    expect(() => db.transaction((tx) => inv.deleteCategory(tx, a.id, null))).toThrow(/where to move/);
    const r = db.transaction((tx) => inv.deleteCategory(tx, a.id, b.id));
    expect(r.message).toMatch(new RegExp(`${a.products} products moved`));
    const after = activeCategories(db);
    expect(after.find((c) => c.id === b.id)!.products).toBe(a.products + b.products);
    expect(after.some((c) => c.id === a.id)).toBe(false);
    // A deleted name can be used again.
    db.transaction((tx) => inv.saveCategories(tx, [...after.map((c) => ({ id: c.id, name: c.name })), { name: a.name }]));
    // Down to one: refused.
    const left = activeCategories(db);
    for (const c of left.slice(1)) db.transaction((tx) => inv.deleteCategory(tx, c.id, left[0].id));
    expect(() => db.transaction((tx) => inv.deleteCategory(tx, left[0].id, null))).toThrow(/at least one/);
  });
});

describe("batch actions", () => {
  it("stop sale blocks every batch of the product with that number; release unblocks them", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "" });
    const x1 = addBatch(db, r.id, { batchNo: "X1", expiryDate: "2027-05-01", qty: 4 });
    const x1b = addBatch(db, r.id, { batchNo: "x1", expiryDate: "2027-08-01", qty: 6 });
    const y = addBatch(db, r.id, { batchNo: "Y", expiryDate: "2027-05-01", qty: 3 });
    db.transaction((tx) => inv.stopSale(tx, x1));
    const st = (id: string) => db.select().from(t.batches).where(eq(t.batches.id, id)).get()!.status;
    expect([st(x1), st(x1b), st(y)]).toEqual(["stopped", "stopped", "ok"]);
    expect(loadInventory(db, TODAY).rows.find((p) => p.id === r.id)!.inStock).toBe(3);
    expect(() => db.transaction((tx) => inv.stopSale(tx, x1b))).toThrow(/not for sale/);
    db.transaction((tx) => inv.releaseSale(tx, x1b));
    expect([st(x1), st(x1b)]).toEqual(["ok", "ok"]);
    expect(audits(db, "batch.stop_sale")).toHaveLength(1);
    expect(audits(db, "batch.release")).toHaveLength(1);
  });

  it("write off takes all units out with a write_off move and can't be repeated", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "" });
    const b = addBatch(db, r.id, { batchNo: "OLD", expiryDate: "2026-11-01", qty: 7 });
    expect(db.transaction((tx) => inv.writeOff(tx, b)).message).toMatch(/Wrote off 7/);
    expect(db.select().from(t.batches).where(eq(t.batches.id, b)).get()).toMatchObject({ qtyOnHand: 0, status: "written_off" });
    expect(db.select().from(t.stockMoves).where(and(eq(t.stockMoves.batchId, b), eq(t.stockMoves.reason, "write_off"))).get()!.qty).toBe(-7);
    expect(() => db.transaction((tx) => inv.writeOff(tx, b))).toThrow(/no stock/);
  });
});

describe("inventory lists", () => {
  it("summarises stock: low, expiring within 90 days, expired, stock value at batch cost", async () => {
    const { db } = await seededDb();
    const r = newProduct(db, { qty: "", minStock: "10" });
    addBatch(db, r.id, { batchNo: "E1", expiryDate: "2027-01-10", qty: 2, cost: 5000 }); // expiring (28 days)
    addBatch(db, r.id, { batchNo: "L1", expiryDate: "2027-12-01", qty: 3, cost: 5000 }); // later
    addBatch(db, r.id, { batchNo: "D1", expiryDate: "2026-12-13", qty: 4, cost: 5000 }); // expired today
    const v = loadInventory(db, TODAY);
    const row = v.rows.find((p) => p.id === r.id)!;
    expect(row).toMatchObject({ inStock: 5, sellableBatches: 2, nextExpiry: "2027-01-10", batchLabel: "2 batches", low: true });
    expect(v.expiring.filter((b) => b.productId === r.id).map((b) => b.batchNo)).toEqual(["E1"]);
    expect(v.expired.filter((b) => b.productId === r.id).map((b) => b.batchNo)).toEqual(["D1"]);
    const before = loadInventory(db, TODAY).stockValue;
    expect(before).toBe(
      db.all<{ v: number }>(sql`select sum(qty_on_hand * cost) as v from batches where status = 'ok' and qty_on_hand > 0 and (expiry_date is null or expiry_date > ${TODAY})`)[0].v,
    );
  });

  it("the seeded list has 106 products with estimate prices and photos marked", async () => {
    const { db } = await seededDb();
    const v = loadInventory(db, TODAY);
    expect(v.rows).toHaveLength(106);
    expect(v.rows.every((p) => p.priceIsEstimate)).toBe(true);
    expect(v.rows.filter((p) => p.hasPhoto)).toHaveLength(76);
  });

  it("high demand counts bills in the last 30 days", async () => {
    const { db } = await seededDb();
    const walk = db.select().from(t.customers).get()!;
    const [b1, b2] = db.select().from(t.batches).limit(2).all();
    let n = 1001;
    const sale = (date: string, b: typeof b1, qty: number) =>
      db.transaction((tx) => {
        const s = tx
          .insert(t.sales)
          .values({ invoiceNo: `SSS-${n++}`, date, customerId: walk.id, subtotal: 1, total: 1, paidAtSale: 1, paymentMethod: "cash" })
          .returning()
          .get();
        tx.insert(t.saleLines).values({ saleId: s.id, productId: b.productId, batchId: b.id, qty, unitPrice: 1, unitCost: 1 }).run();
      });
    sale("2026-12-10", b1, 2);
    sale("2026-12-11", b1, 1);
    sale("2026-12-12", b2, 5);
    sale("2026-11-01", b2, 9); // too old
    expect(highDemand(db, TODAY)).toEqual([
      { productId: b1.productId, bills: 2, qty: 3 },
      { productId: b2.productId, bills: 1, qty: 5 },
    ]);
  });

  it("product detail lists stocked batches, earliest expiry first, with the wholesaler", async () => {
    const { db } = await seededDb();
    const seeded = db.select().from(t.batches).where(sql`${t.batches.supplierId} is not null`).get()!;
    const d = productDetail(db, seeded.productId, TODAY)!;
    expect(d.batches[0].supplierName).toBeTruthy();
    const r = newProduct(db, { qty: "" });
    addBatch(db, r.id, { batchNo: "N", expiryDate: null, qty: 1 });
    addBatch(db, r.id, { batchNo: "B", expiryDate: "2027-09-01", qty: 1 });
    addBatch(db, r.id, { batchNo: "A", expiryDate: "2027-02-01", qty: 1 });
    expect(productDetail(db, r.id, TODAY)!.batches.map((b) => b.batchNo)).toEqual(["A", "B", "N"]);
    expect(productDetail(db, "00000000-0000-4000-8000-000000000000", TODAY)).toBeNull();
  });
});

describe("stock ledger", () => {
  it("shows every move with its source and a running balance", async () => {
    const { db } = await seededDb();
    // A seeded product received on a purchase order.
    const b = db.select().from(t.batches).where(sql`${t.batches.purchaseOrderId} is not null`).get()!;
    const po = db.select().from(t.purchaseOrders).where(eq(t.purchaseOrders.id, b.purchaseOrderId!)).get()!;
    const sup = db.select().from(t.suppliers).where(eq(t.suppliers.id, po.supplierId)).get()!;
    const extra = addBatch(db, b.productId, { batchNo: "Z9", expiryDate: "2026-12-01", qty: 4 });
    db.transaction((tx) => inv.writeOff(tx, extra));

    const L = productLedger(db, b.productId)!;
    const first = L.rows.find((r) => r.kind === "purchase")!;
    expect(first).toMatchObject({ ref: po.billRef || po.number, party: sup.name, day: po.receivedDate, to: `/purchases/${po.id}` });
    const last2 = L.rows.slice(-2);
    expect(last2.map((r) => [r.kind, r.qtyIn, r.qtyOut])).toEqual([
      ["opening", 4, 0],
      ["write_off", 0, 4],
    ]);
    let bal = 0;
    for (const r of L.rows) {
      bal += r.qtyIn - r.qtyOut;
      expect(r.balance).toBe(bal);
    }
    const onHand = db.all<{ n: number }>(sql`select sum(qty_on_hand) as n from batches where product_id = ${b.productId}`)[0].n;
    expect(L.rows.at(-1)!.balance).toBe(onHand);
  });
});

describe("photos", () => {
  it("an uploaded photo replaces the example one, and remove takes it away", async () => {
    const { db } = await seededDb();
    const p = db.select().from(t.products).where(sql`${t.products.imageVersion} > 0`).get()!;
    const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#c81e3a" } })
      .png()
      .toBuffer();
    const img = await processImage(png);
    db.transaction((tx) => inv.setPhoto(tx, p.id, img));
    const d = productDetail(db, p.id, TODAY)!;
    expect(d.image).toMatchObject({ sourceUrl: "upload" });
    expect(d.imageVersion).toBe(p.imageVersion + 1);
    expect((await sharp(productImage(db, p.id, "thumb")!).metadata()).width).toBe(400);
    expect((await sharp(productImage(db, p.id, "large")!).metadata()).width).toBe(900);

    db.transaction((tx) => inv.removePhoto(tx, p.id));
    const g = productDetail(db, p.id, TODAY)!;
    expect(g).toMatchObject({ image: null, hasPhoto: false, imageVersion: p.imageVersion + 2 });
    expect(productImage(db, p.id, "thumb")).toBeNull();
    expect(() => db.transaction((tx) => inv.removePhoto(tx, p.id))).toThrow(/no photo/);
  });

  it("refuses a file that isn't a photo", async () => {
    await expect(processImage(Buffer.from("not an image"))).rejects.toThrow(/isn't a photo/);
  });
});
