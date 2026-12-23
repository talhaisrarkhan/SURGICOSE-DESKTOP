/**
 * What the Inventory screens read (brief §6.5): the product list with stock summaries,
 * the expiring and expired batch lists, high demand, product detail and the stock ledger.
 */
import { and, asc, desc, eq, gt, gte, isNull, ne, sql } from "drizzle-orm";
import type { BatchRow, CategoryInfo, HotRow, LedgerRow, LedgerView, ProductDetail, ProductRow } from "@shared/api";
import { addDays, karachiDay, type IsoDay } from "@shared/dates";
import { expiryState, fefoCompare, isSellable, summarizeProduct, type BatchLite } from "@shared/stock";
import type { DbOrTx } from "../db/client";
import * as t from "../db/schema";

const batchCols = {
  id: t.batches.id,
  productId: t.batches.productId,
  batchNo: t.batches.batchNo,
  mfgDate: t.batches.mfgDate,
  expiryDate: t.batches.expiryDate,
  qtyOnHand: t.batches.qtyOnHand,
  cost: t.batches.cost,
  status: t.batches.status,
  createdAt: t.batches.createdAt,
};

const productCols = {
  id: t.products.id,
  sku: t.products.sku,
  name: t.products.name,
  categoryId: t.products.categoryId,
  categoryName: t.categories.name,
  unit: t.products.unit,
  costPrice: t.products.costPrice,
  hospitalPrice: t.products.hospitalPrice,
  pharmacyPrice: t.products.pharmacyPrice,
  minStock: t.products.minStock,
  hasExpiry: t.products.hasExpiry,
  priceIsEstimate: t.products.priceIsEstimate,
  imageVersion: t.products.imageVersion,
  hasPhoto: sql<number>`exists(select 1 from product_images pi where pi.product_id = "products"."id")`,
};

type ProductBase = Omit<ProductRow, "inStock" | "sellableBatches" | "nextExpiry" | "batchLabel" | "low" | "hasPhoto"> & { hasPhoto: number | boolean };

function withStock(p: ProductBase, bs: BatchLite[], today: IsoDay): ProductRow {
  const s = summarizeProduct(bs, today);
  return {
    ...p,
    hasPhoto: !!p.hasPhoto,
    inStock: s.inStock,
    sellableBatches: s.sellable.length,
    nextExpiry: s.nextExpiry?.expiryDate ?? null,
    batchLabel: s.batchLabel,
    low: s.inStock < p.minStock,
  };
}

export function activeCategories(db: DbOrTx): CategoryInfo[] {
  return db
    .select({
      id: t.categories.id,
      name: t.categories.name,
      products: sql<number>`(select count(*) from products p where p.category_id = "categories"."id" and p.deleted_at is null)`,
    })
    .from(t.categories)
    .where(isNull(t.categories.deletedAt))
    .orderBy(asc(t.categories.sortOrder), asc(t.categories.name))
    .all();
}

/** Every product with its stock summary, plus the batch lists for the Expiring and Expired tabs. */
export function loadInventory(db: DbOrTx, today: IsoDay) {
  const prods = db
    .select(productCols)
    .from(t.products)
    .innerJoin(t.categories, eq(t.categories.id, t.products.categoryId))
    .where(isNull(t.products.deletedAt))
    .orderBy(sql`lower(${t.products.name})`)
    .all();
  const bs: BatchRow[] = db
    .select({ ...batchCols, productName: t.products.name, productUnit: t.products.unit, supplierName: t.suppliers.name })
    .from(t.batches)
    .innerJoin(t.products, eq(t.products.id, t.batches.productId))
    .leftJoin(t.suppliers, eq(t.suppliers.id, t.batches.supplierId))
    .where(and(gt(t.batches.qtyOnHand, 0), ne(t.batches.status, "written_off"), isNull(t.products.deletedAt)))
    .all();
  const byProduct = new Map<string, BatchRow[]>();
  for (const b of bs) byProduct.set(b.productId, [...(byProduct.get(b.productId) ?? []), b]);

  const rows = prods.map((p) => withStock(p, byProduct.get(p.id) ?? [], today));
  const ok = bs.filter((b) => b.status === "ok");
  const byExpiry = (a: BatchRow, b: BatchRow) => (a.expiryDate! < b.expiryDate! ? -1 : a.expiryDate! > b.expiryDate! ? 1 : a.productName.localeCompare(b.productName));
  return {
    today,
    rows,
    expiring: ok.filter((b) => isSellable(b, today) && expiryState(b.expiryDate, today) === "expiring").sort(byExpiry),
    expired: ok.filter((b) => expiryState(b.expiryDate, today) === "expired").sort(byExpiry),
    stopped: bs.filter((b) => b.status === "stopped"),
    batches: [...bs].sort((a, b) => fefoCompare(a, b) || a.productName.localeCompare(b.productName)),
    stockValue: ok.filter((b) => isSellable(b, today)).reduce((v, b) => v + b.qtyOnHand * b.cost, 0),
  };
}

/** Top 10 products by number of bills in the last 30 days (§6.5 High demand). */
export function highDemand(db: DbOrTx, today: IsoDay): HotRow[] {
  const from = addDays(today, -29);
  return db
    .select({
      productId: t.saleLines.productId,
      bills: sql<number>`count(distinct ${t.sales.id})`,
      qty: sql<number>`sum(${t.saleLines.qty})`,
    })
    .from(t.saleLines)
    .innerJoin(t.sales, eq(t.sales.id, t.saleLines.saleId))
    .where(and(gte(t.sales.date, from), isNull(t.sales.deletedAt)))
    .groupBy(t.saleLines.productId)
    .orderBy(desc(sql`count(distinct ${t.sales.id})`), desc(sql`sum(${t.saleLines.qty})`))
    .limit(10)
    .all();
}

export function productDetail(db: DbOrTx, id: string, today: IsoDay): ProductDetail | null {
  const p = db
    .select(productCols)
    .from(t.products)
    .innerJoin(t.categories, eq(t.categories.id, t.products.categoryId))
    .where(and(eq(t.products.id, id), isNull(t.products.deletedAt)))
    .get();
  if (!p) return null;
  const image = db
    .select({ sourceUrl: t.productImages.sourceUrl, license: t.productImages.license, attribution: t.productImages.attribution })
    .from(t.productImages)
    .where(eq(t.productImages.productId, id))
    .get();
  const bs = db
    .select({ ...batchCols, supplierName: t.suppliers.name })
    .from(t.batches)
    .leftJoin(t.suppliers, eq(t.suppliers.id, t.batches.supplierId))
    .where(and(eq(t.batches.productId, id), gt(t.batches.qtyOnHand, 0), ne(t.batches.status, "written_off")))
    .orderBy(sql`${t.batches.expiryDate} is null`, asc(t.batches.expiryDate), asc(t.batches.createdAt))
    .all();
  return { ...withStock(p, bs, today), image: image ?? null, batches: bs };
}

export function unitsInUse(db: DbOrTx): string[] {
  return db
    .selectDistinct({ unit: t.products.unit })
    .from(t.products)
    .where(isNull(t.products.deletedAt))
    .all()
    .map((x) => x.unit);
}

/** The photo bytes for the surgicoz-img: protocol. */
export function productImage(db: DbOrTx, id: string, size: "thumb" | "large"): Buffer | null {
  const r = db
    .select({ large: t.productImages.large, thumb: t.productImages.thumb })
    .from(t.productImages)
    .where(eq(t.productImages.productId, id))
    .get();
  return r ? (size === "large" ? r.large : r.thumb) : null;
}

/* ------------------------------------------------------------ the ledger */

/**
 * Stock ledger: everything that moved one product in or out, by day, with a running balance.
 * A bill, return or purchase shows once per batch with its final effect, however often it was
 * changed; deleted ones and deleted stock changes cancel out and are left out.
 */
export function productLedger(db: DbOrTx, productId: string): LedgerView | null {
  const product = db.select({ id: t.products.id, name: t.products.name, sku: t.products.sku, unit: t.products.unit }).from(t.products).where(eq(t.products.id, productId)).get();
  if (!product) return null;
  const moves = db
    .select({ m: t.stockMoves, batchNo: t.batches.batchNo })
    .from(t.stockMoves)
    .innerJoin(t.batches, eq(t.batches.id, t.stockMoves.batchId))
    .where(and(eq(t.batches.productId, productId), isNull(t.stockMoves.undoneAt)))
    .orderBy(asc(t.stockMoves.createdAt), sql`"stock_moves"."rowid"`)
    .all()
    .filter((x) => x.m.refTable !== "stock_moves");

  type Entry = { id: string; at: string; qty: number; reason: LedgerRow["kind"]; batchId: string; batchNo: string; refTable: string | null; refId: string | null; day: string | null; note: string };
  const entries = new Map<string, Entry>();
  for (const { m, batchNo } of moves) {
    const isDoc = m.refTable !== null && DOCS.has(m.refTable);
    const key = isDoc ? `${m.refTable}|${m.refId}|${m.batchId}|${m.reason}` : m.id;
    const e = entries.get(key);
    if (e) e.qty += m.qty;
    else entries.set(key, { id: m.id, at: m.createdAt, qty: m.qty, reason: m.reason, batchId: m.batchId, batchNo, refTable: m.refTable, refId: m.refId, day: m.day, note: m.note ?? "" });
  }

  const docs = {
    purchase_orders: new Map(db.all<Doc>(sql`select x.id, coalesce(nullif(x.bill_ref, ''), x.number) as ref, coalesce(x.received_date, x.date) as day, s.name as party, x.id as open from purchase_orders x join suppliers s on s.id = x.supplier_id`).map((d) => [d.id, d])),
    sales: new Map(db.all<Doc>(sql`select x.id, x.invoice_no as ref, x.date as day, c.name as party, x.id as open from sales x join customers c on c.id = x.customer_id where x.id in (select sale_id from sale_lines where product_id = ${productId})`).map((d) => [d.id, d])),
    returns: new Map(db.all<Doc>(sql`select x.id, 'Return on ' || s.invoice_no as ref, x.date as day, c.name as party, x.sale_id as open from returns x join sales s on s.id = x.sale_id join customers c on c.id = x.customer_id`).map((d) => [d.id, d])),
    supplier_returns: new Map(db.all<Doc>(sql`select x.id, x.note as ref, x.date as day, s.name as party, x.supplier_id as open from supplier_returns x join suppliers s on s.id = x.supplier_id`).map((d) => [d.id, d])),
  };
  const link = { purchase_orders: "/purchases/", sales: "/bills/", returns: "/bills/", supplier_returns: "/wholesalers/" };

  const rows = [...entries.values()]
    .filter((e) => e.qty !== 0)
    .map((e) => {
      const table = e.refTable as keyof typeof docs | null;
      const doc = table && table in docs ? docs[table].get(e.refId ?? "") : undefined;
      return {
        e,
        day: doc?.day ?? e.day ?? karachiDay(new Date(e.at)),
        ref: doc?.ref ?? e.note,
        party: doc?.party ?? "",
        to: doc && table ? link[table] + doc.open : null,
        hand: e.refTable === "batches" || e.refTable === "products",
      };
    })
    .sort((a, b) => (a.day !== b.day ? (a.day < b.day ? -1 : 1) : a.e.at < b.e.at ? -1 : a.e.at > b.e.at ? 1 : 0));

  let balance = 0;
  const out: LedgerRow[] = rows.map(({ e, ...r }) => {
    balance += e.qty;
    return { id: e.id, day: r.day, kind: e.reason, ref: r.ref, party: r.party, to: r.to, hand: r.hand, batchId: e.batchId, batchNo: e.batchNo, qtyIn: e.qty > 0 ? e.qty : 0, qtyOut: e.qty < 0 ? -e.qty : 0, balance };
  });
  return { product, rows: out };
}
type Doc = { id: string; ref: string; day: IsoDay; party: string; open: string };
const DOCS = new Set(["sales", "returns", "purchase_orders", "supplier_returns"]);
