import { describe, expect, it } from "vitest";
import { count, eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import { supplierBalances } from "@main/services/suppliers";
import { dataSummary } from "@main/services/dashboard";
import { seedFirstRun } from "@main/services/seed";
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
