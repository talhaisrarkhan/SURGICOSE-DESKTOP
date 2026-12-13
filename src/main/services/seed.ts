/**
 * First run: loads the client's real 8 Dec 2026 bills (docs/seed-data.json) and the bundled
 * example product photos into an empty database, in ONE transaction (brief §7).
 * Photos are re-encoded first (async, sharp); everything else is synchronous SQLite.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { markupToWholeRupee, DEFAULT_MARKUP_PCT, rupeesToPaisa } from "@shared/money";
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
export async function seedFirstRun(db: Db, root: string): Promise<SeedSummary> {
  if (!isEmpty(db)) throw new Error("The database already has data. Seeding only runs on an empty database.");
  const data = JSON.parse(await readFile(join(root, "docs", "seed-data.json"), "utf8")) as SeedData;
  const map = JSON.parse(await readFile(join(root, "docs", "catalog-image-map.json"), "utf8")) as Record<string, string>;

  // Photos: optional. Without the pack, products simply show their category icon.
  let manifest: Manifest;
  try {
    manifest = JSON.parse(await readFile(join(root, "assets", "catalog", "manifest.json"), "utf8")) as Manifest;
  } catch {
    manifest = {};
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
