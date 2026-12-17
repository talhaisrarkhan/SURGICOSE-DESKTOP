import { describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import { supplierBalances } from "@main/services/suppliers";
import { dataSummary } from "@main/services/dashboard";
import { clearStarterData, seedFirstRun, unusedStarterData } from "@main/services/seed";
import { freshDb } from "./helpers";
import { ROOT, seededDb } from "./helpers";
import map from "../../docs/catalog-image-map.json";
import manifest from "../../assets/catalog/manifest.json";

describe("first-run seed", () => {
  it("loads the 8 Dec bills: products, wholesalers, purchases, batches", async () => {
    const { db, summary } = await seededDb();
    expect(summary).toMatchObject({ products: 106, suppliers: 4, purchases: 5, batches: 106 });
    expect(db.select({ n: count() }).from(t.categories).get()!.n).toBe(4);
    expect(db.select({ n: count() }).from(t.stockMoves).get()!.n).toBe(106);
    const s = db.select().from(t.settings).get()!;
    expect(s).toMatchObject({ businessName: "Sajjad Surgical Supply", address: "Abbottabad, Khyber Pakhtunkhwa", phone: "0325-9952487", nextPurchaseNo: 6, nextInvoiceNo: 1001, salesTaxEnabled: false });
    const walk = db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).all();
    expect(walk).toHaveLength(1);
  });

  it("prices every product at cost + 15% as an estimate", async () => {
    const { db } = await seededDb();
    const p = db.select().from(t.products).where(eq(t.products.sku, "P012")).get()!; // cost Rs 20.50
    expect(p.costPrice).toBe(2050);
    expect(p.hospitalPrice).toBe(2400); // 23.575 → Rs 24
    expect(p.pharmacyPrice).toBe(2400);
    expect(db.select().from(t.products).all().every((x) => x.priceIsEstimate)).toBe(true);
  });

  it("gives the expected wholesaler balances", async () => {
    const { db } = await seededDb();
    const by = Object.fromEntries(supplierBalances(db).map((s) => [s.name, s.owed]));
    expect(by["A One Enterprises"]).toBe(116154000); // Rs 1,161,540
    expect(by["Wholesaler of invoices 26390 and 26396"]).toBe(131608000); // Rs 1,316,080
    expect(by["Sher Zaman Khan"]).toBe(0); // paid in cash, less the Rs 600 discount
    expect(by["Mudassar Shah"]).toBe(0);
  });

  it("loads the example photos and gives each mapped product its photo", async () => {
    const { db, summary } = await seededDb();
    const keys = new Set(Object.keys(manifest));
    const expected = Object.values(map as Record<string, string>).filter((k) => keys.has(k)).length;
    expect(summary.photoTypes).toBe(19);
    expect(summary.productsWithPhoto).toBe(expected);
    const img = db.select().from(t.productImages).get()!;
    expect(img.thumb.subarray(8, 12).toString()).toBe("WEBP");
    expect(img.attribution).not.toBe("");
    expect(dataSummary(db)).toMatchObject({ products: 106, productsWithPhoto: expected, batches: 106 });
  });

  it("refuses to seed twice", async () => {
    const { db } = await seededDb();
    await expect(seedFirstRun(db, ROOT)).rejects.toThrow(/already has data/);
  });
});

describe("installed app: product list only (from v0.3.0)", () => {
  const counts = (db: ReturnType<typeof freshDb>["db"]) => ({
    products: db.select({ n: count() }).from(t.products).get()!.n,
    batches: db.select({ n: count() }).from(t.batches).get()!.n,
    moves: db.select({ n: count() }).from(t.stockMoves).get()!.n,
    suppliers: db.select({ n: count() }).from(t.suppliers).get()!.n,
    orders: db.select({ n: count() }).from(t.purchaseOrders).get()!.n,
    payments: db.select({ n: count() }).from(t.payments).get()!.n,
    photos: db.select({ n: count() }).from(t.productImages).get()!.n,
    examples: db.select({ n: count() }).from(t.catalogImages).get()!.n,
  });

  it("a new install gets the 106 products and nothing else: no stock, wholesalers, purchases, payments or photos", async () => {
    const { db } = freshDb();
    const s = await seedFirstRun(db, ROOT);
    expect(s).toMatchObject({ products: 106, suppliers: 0, purchases: 0, batches: 0, photoTypes: 0 });
    expect(counts(db)).toEqual({ products: 106, batches: 0, moves: 0, suppliers: 0, orders: 0, payments: 0, photos: 0, examples: 0 });
    expect(db.select().from(t.settings).get()!.nextPurchaseNo).toBe(1);
    expect(db.select({ n: count() }).from(t.categories).get()!.n).toBe(4);
    expect(db.select().from(t.customers).all().map((c) => c.isWalkIn)).toEqual([true]);
    expect(unusedStarterData(db)).toBe(false);
  });

  it("an old install that was never used loses the starter stock, keeps products, uploads and settings", async () => {
    const { db } = await seededDb();
    const p = db.select().from(t.products).where(eq(t.products.sku, "P012")).get()!;
    db.update(t.settings).set({ warrantyName: "Ali Khan" }).run();
    db.delete(t.productImages).where(eq(t.productImages.productId, p.id)).run();
    db.insert(t.productImages).values({ productId: p.id, large: Buffer.from([1]), thumb: Buffer.from([1]), width: 1, height: 1, sourceUrl: "upload" }).run();
    expect(unusedStarterData(db)).toBe(true);
    const r = clearStarterData(db);
    expect(r).toMatchObject({ batches: 106, purchases: 5, suppliers: 4, payments: 2 });
    expect(counts(db)).toEqual({ products: 106, batches: 0, moves: 0, suppliers: 0, orders: 0, payments: 0, photos: 1, examples: 0 });
    const s = db.select().from(t.settings).get()!;
    expect(s.warrantyName).toBe("Ali Khan");
    expect(s.nextPurchaseNo).toBe(1);
    expect(unusedStarterData(db)).toBe(false);
  });

  it("an old install that was used is never touched", async () => {
    const used = async (change: (db: Awaited<ReturnType<typeof seededDb>>["db"]) => void) => {
      const { db } = await seededDb();
      change(db);
      return unusedStarterData(db);
    };
    expect(await used(() => {})).toBe(true);
    expect(await used((db) => db.insert(t.customers).values({ name: "City Hospital", type: "hospital" }).run())).toBe(false);
    expect(await used((db) => db.insert(t.expenses).values({ date: "2026-12-10", title: "Tea", amount: 10000, method: "cash" }).run())).toBe(false);
    expect(await used((db) => db.insert(t.suppliers).values({ name: "New wholesaler", createdAt: "2999-01-01T00:00:00.000Z" }).run())).toBe(false);
    expect(
      await used((db) => {
        const b = db.select().from(t.batches).get()!;
        db.insert(t.stockMoves).values({ batchId: b.id, qty: -1, reason: "write_off" }).run();
      }),
    ).toBe(false);
  });
});
