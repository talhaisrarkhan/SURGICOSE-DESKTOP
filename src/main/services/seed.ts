/**
 * First run (brief §7, changed after v0.2.1 at the client's request):
 * - "products" (the installed app): the business details, the 4 categories, the 106 products
 *   from the 8 Dec 2026 bills (names, codes, costs, estimate prices) and the walk-in customer.
 *   No stock, wholesalers, purchases, payments or example photos: the shop enters its own.
 * - "full" (tests and `pnpm seed:demo` only): also the wholesalers, received purchases with
 *   stock, payments and example photos from docs/seed-data.json and assets/catalog.
 * One transaction. Photos are re-encoded first (async, sharp); the rest is synchronous SQLite.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { markupToWholeRupee, DEFAULT_MARKUP_PCT, rupeesToPaisa } from "@shared/money";
import { eq, ne, sql } from "drizzle-orm";
import { NOT_RECORDED } from "@shared/stock";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { audit } from "./audit";
import { catalogImage, type ProcessedImage } from "./images";
import { moveStock } from "./stock-moves";

type SeedData = {
  settings: { businessName: string; address: string; phone: string };
  categories: string[];
  products: { sku: string; name: string; category: string; unit: string; cost: number; minStock: number; hasExpiry: boolean }[];
  suppliers: { key: string; name: string; address: string; phone: string; openingBalance: number }[];
  purchases: { supplier: string; billNo: string; date: string; lines: { sku: string; qty: number; rate: number }[] }[];
  supplierPayments: { supplier: string; date: string; amount: number; method: "cash" | "jazzcash" | "bank"; note: string }[];
};
type Manifest = Record<string, { file: string; sourceUrl: string; license: string; attribution: string }>;

/** The day the client started (their first bills). Opening cash is "before" this day. */
export const START_DATE = "2026-12-08";

const CATEGORY_ICON: Record<string, string> = {
  Instruments: "scissors",
  "Injection & IV": "syringe",
  "Dressing & disposables": "bandage",
  Equipment: "monitor",
};

export function isEmpty(db: Db): boolean {
  return db.select({ id: t.settings.id }).from(t.settings).all().length === 0;
}

export type SeedSummary = { products: number; suppliers: number; purchases: number; batches: number; photoTypes: number; productsWithPhoto: number };

/**
 * Seeds an empty database from `root` (the project folder in development, the
 * resources folder when installed). Refuses to run on a database that has data.
 */
export async function seedFirstRun(db: Db, root: string, starter: "products" | "full" = "products"): Promise<SeedSummary> {
  if (!isEmpty(db)) throw new Error("The database already has data. Seeding only runs on an empty database.");
  const full = starter === "full";
  const raw = JSON.parse(await readFile(join(root, "docs", "seed-data.json"), "utf8")) as SeedData;
  const data: SeedData = full ? raw : { ...raw, suppliers: [], purchases: [], supplierPayments: [] };
  const map = full ? (JSON.parse(await readFile(join(root, "docs", "catalog-image-map.json"), "utf8")) as Record<string, string>) : {};

  // Photos: only in "full". Without them, products simply show their category icon.
  let manifest: Manifest = {};
  if (full) {
    try {
      manifest = JSON.parse(await readFile(join(root, "assets", "catalog", "manifest.json"), "utf8")) as Manifest;
    } catch {
      manifest = {};
    }
  }
  const photos = new Map<string, ProcessedImage & Manifest[string]>();
  for (const [key, m] of Object.entries(manifest)) {
    const img = await catalogImage(await readFile(join(root, "assets", "catalog", m.file)));
    photos.set(key, { ...img, ...m });
  }

  return db.transaction((tx) => {
    tx.insert(t.settings)
      .values({
        id: 1,
        businessName: data.settings.businessName,
        address: data.settings.address,
        phone: data.settings.phone,
        startDate: START_DATE,
        nextPurchaseNo: data.purchases.length + 1,
      })
      .run();
    tx.insert(t.appLock).values({ id: 1, pinHash: null }).run();

    const catId = new Map<string, string>();
    data.categories.forEach((name, i) => {
      const row = tx.insert(t.categories).values({ name, icon: CATEGORY_ICON[name] ?? "package", sortOrder: i }).returning({ id: t.categories.id }).get();
      catId.set(name, row.id);
    });

    for (const [key, p] of photos) {
      tx.insert(t.catalogImages)
        .values({ key, large: p.large, thumb: p.thumb, width: p.width, height: p.height, sourceUrl: p.sourceUrl, license: p.license, attribution: p.attribution })
        .run();
    }

    const prodId = new Map<string, string>();
    let productsWithPhoto = 0;
    for (const p of data.products) {
      const categoryId = catId.get(p.category);
      if (!categoryId) throw new Error(`Unknown category ${p.category} for ${p.sku}`);
      const cost = rupeesToPaisa(p.cost);
      const price = markupToWholeRupee(cost, DEFAULT_MARKUP_PCT);
      const photo = photos.get(map[p.sku] ?? "");
      const row = tx
        .insert(t.products)
        .values({
          sku: p.sku,
          name: p.name,
          categoryId,
          unit: p.unit,
          costPrice: cost,
          hospitalPrice: price,
          pharmacyPrice: price,
          minStock: p.minStock,
          hasExpiry: p.hasExpiry,
          priceIsEstimate: true,
          imageVersion: photo ? 1 : 0,
        })
        .returning({ id: t.products.id })
        .get();
      prodId.set(p.sku, row.id);
      if (photo) {
        tx.insert(t.productImages)
          .values({ productId: row.id, large: photo.large, thumb: photo.thumb, width: photo.width, height: photo.height, sourceUrl: photo.sourceUrl, license: photo.license, attribution: photo.attribution })
          .run();
        productsWithPhoto++;
      }
    }

    const supId = new Map<string, string>();
    for (const s of data.suppliers) {
      const row = tx
        .insert(t.suppliers)
        .values({ name: s.name, address: s.address, phone: s.phone, openingBalance: rupeesToPaisa(s.openingBalance) })
        .returning({ id: t.suppliers.id })
        .get();
      supId.set(s.key, row.id);
    }

    let batchCount = 0;
    data.purchases.forEach((po, i) => {
      const supplierId = supId.get(po.supplier);
      if (!supplierId) throw new Error(`Unknown wholesaler ${po.supplier} in ${po.billNo}`);
      const order = tx
        .insert(t.purchaseOrders)
        .values({ number: `PO-${i + 1}`, supplierId, date: po.date, status: "received", billRef: po.billNo, receivedDate: po.date })
        .returning({ id: t.purchaseOrders.id })
        .get();
      for (const l of po.lines) {
        const productId = prodId.get(l.sku);
        if (!productId) throw new Error(`Unknown SKU ${l.sku} in ${po.billNo}`);
        const rate = rupeesToPaisa(l.rate);
        tx.insert(t.purchaseLines).values({ purchaseOrderId: order.id, productId, qtyOrdered: l.qty, qtyReceived: l.qty, rate }).run();
        const b = tx
          .insert(t.batches)
          .values({ productId, batchNo: NOT_RECORDED, mfgDate: null, expiryDate: null, qtyOnHand: 0, cost: rate, supplierId, purchaseOrderId: order.id })
          .returning({ id: t.batches.id })
          .get();
        moveStock(tx, { batchId: b.id, qty: l.qty, reason: "purchase", refTable: "purchase_orders", refId: order.id, note: po.billNo });
        batchCount++;
      }
    });

    for (const p of data.supplierPayments) {
      const supplierId = supId.get(p.supplier);
      if (!supplierId) throw new Error(`Unknown wholesaler ${p.supplier} in a payment`);
      tx.insert(t.payments).values({ direction: "out", supplierId, date: p.date, amount: rupeesToPaisa(p.amount), method: p.method, note: p.note }).run();
    }

    tx.insert(t.customers).values({ name: "Walk-in customer", type: "walkin", location: "Counter", isWalkIn: true }).run();

    const summary: SeedSummary = {
      products: data.products.length,
      suppliers: data.suppliers.length,
      purchases: data.purchases.length,
      batches: batchCount,
      photoTypes: photos.size,
      productsWithPhoto,
    };
    audit(tx, { action: "app.seed", entity: "settings", entityId: "1", after: summary });
    return summary;
  });
}

/**
 * PCs installed before v0.3.0 got the "full" starter data (stock, wholesalers, purchases,
 * payments, example photos). If that data was never used, it is taken away so the shop starts
 * with its product list only. "Never used" means: no bills, returns, customers, expenses,
 * customer orders or wholesaler returns/refunds, and no purchase order, wholesaler, batch, stock
 * move or payment added after the first-run seed. Anything else: nothing is touched.
 */
export function unusedStarterData(db: Db): boolean {
  const seed = db.select({ at: t.auditLog.createdAt }).from(t.auditLog).where(eq(t.auditLog.action, "app.seed")).get();
  if (!seed) return false;
  const one = (q: string) => (db.get<{ n: number }>(sql.raw(q))?.n ?? 0) > 0;
  const at = seed.at.replace(/'/g, "");
  // Anything the owner changed by hand (a wholesaler's phone, an expiry date, a price…) means it is in use.
  if (one(`select count(*) as n from audit_log where created_at > '${at}' and action not like 'settings.%' and action not like 'licence.%' and action not like 'backup.%'`)) return false;
  if (!one("select count(*) as n from purchase_orders") && !one("select count(*) as n from suppliers") && !one("select count(*) as n from catalog_images")) return false;
  for (const table of ["sales", "returns", "expenses", "customer_orders", "supplier_returns", "supplier_refunds"]) if (one(`select count(*) as n from ${table}`)) return false;
  if (one("select count(*) as n from customers where is_walk_in = 0")) return false;
  for (const table of ["purchase_orders", "suppliers", "batches", "stock_moves", "payments"]) if (one(`select count(*) as n from ${table} where created_at > '${at}'`)) return false;
  if (one("select count(*) as n from stock_moves where reason <> 'purchase'")) return false;
  return true;
}

/** Takes the unused starter data away (see unusedStarterData). The caller backs up first. */
export function clearStarterData(db: Db): { batches: number; purchases: number; suppliers: number; payments: number; photos: number } {
  return db.transaction((tx) => {
    const photoIds = tx.select({ id: t.productImages.productId }).from(t.productImages).where(ne(t.productImages.sourceUrl, "upload")).all();
    tx.delete(t.stockMoves).run();
    const batches = tx.delete(t.batches).run().changes;
    tx.delete(t.purchaseLines).run();
    const purchases = tx.delete(t.purchaseOrders).run().changes;
    const payments = tx.delete(t.payments).run().changes;
    const suppliers = tx.delete(t.suppliers).run().changes;
    tx.delete(t.productImages).where(ne(t.productImages.sourceUrl, "upload")).run();
    tx.delete(t.catalogImages).run();
    for (const { id } of photoIds) tx.update(t.products).set({ imageVersion: sql`${t.products.imageVersion} + 1` }).where(eq(t.products.id, id)).run();
    tx.update(t.settings).set({ nextPurchaseNo: 1 }).where(eq(t.settings.id, 1)).run();
    const r = { batches, purchases, suppliers, payments, photos: photoIds.length };
    audit(tx, { action: "app.clear_starter", entity: "settings", entityId: "1", after: r });
    return r;
  });
}
