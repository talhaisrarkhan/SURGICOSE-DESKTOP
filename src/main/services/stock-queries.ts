/**
 * What the Inventory screens read (brief §6.5): the product list with stock summaries,
 * the expiring and expired batch lists, high demand, product detail and the stock ledger.
 */
import { and, asc, desc, eq, gt, gte, isNull, ne, sql } from "drizzle-orm";
import type { BatchRow, CategoryInfo, HotRow, LedgerRow, LedgerView, ProductDetail, ProductRow } from "@shared/api";
import { addDays, karachiDay, type IsoDay } from "@shared/dates";
import { expiryState, isSellable, summarizeProduct, type BatchLite } from "@shared/stock";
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
    .where(gte(t.sales.date, from))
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
 * Stock ledger: every stock move of one product, oldest first, with a running balance.
 * Each move names what caused it, so the count on the shelf can be explained line by line.
 */
export function productLedger(db: DbOrTx, productId: string): LedgerView | null {
  const product = db.select({ id: t.products.id, name: t.products.name, sku: t.products.sku, unit: t.products.unit }).from(t.products).where(eq(t.products.id, productId)).get();
  if (!product) return null;
  const m = (table: string) => sql.raw(`"stock_moves"."ref_table" = '${table}' and x.id = "stock_moves"."ref_id"`);
  const rows = db
    .select({
      id: t.stockMoves.id,
      qty: t.stockMoves.qty,
      reason: t.stockMoves.reason,
      refId: t.stockMoves.refId,
      note: t.stockMoves.note,
      createdAt: t.stockMoves.createdAt,
      batchId: t.batches.id,
      batchNo: t.batches.batchNo,
      poNumber: sql<string | null>`(select x.number from purchase_orders x where ${m("purchase_orders")})`,
      poDate: sql<string | null>`(select coalesce(x.received_date, x.date) from purchase_orders x where ${m("purchase_orders")})`,
      poSupplier: sql<string | null>`(select s.name from purchase_orders x join suppliers s on s.id = x.supplier_id where ${m("purchase_orders")})`,
      saleNo: sql<string | null>`(select x.invoice_no from sales x where ${m("sales")})`,
      saleDate: sql<string | null>`(select x.date from sales x where ${m("sales")})`,
      saleCustomer: sql<string | null>`(select c.name from sales x join customers c on c.id = x.customer_id where ${m("sales")})`,
      retSaleId: sql<string | null>`(select x.sale_id from returns x where ${m("returns")})`,
      retNo: sql<string | null>`(select s.invoice_no from returns x join sales s on s.id = x.sale_id where ${m("returns")})`,
      retDate: sql<string | null>`(select x.date from returns x where ${m("returns")})`,
      retCustomer: sql<string | null>`(select c.name from returns x join customers c on c.id = x.customer_id where ${m("returns")})`,
      srDate: sql<string | null>`(select x.date from supplier_returns x where ${m("supplier_returns")})`,
      srSupplier: sql<string | null>`(select s.name from supplier_returns x join suppliers s on s.id = x.supplier_id where ${m("supplier_returns")})`,
    })
    .from(t.stockMoves)
    .innerJoin(t.batches, eq(t.batches.id, t.stockMoves.batchId))
    .where(eq(t.batches.productId, productId))
    .orderBy(asc(t.stockMoves.createdAt), sql`"stock_moves"."rowid"`)
    .all();

  let balance = 0;
  const out: LedgerRow[] = rows.map((r) => {
    balance += r.qty;
    let day: IsoDay = karachiDay(new Date(r.createdAt));
    let ref = r.note ?? "";
    let party = "";
    let to: string | null = null;
    if (r.poNumber) {
      ref = r.poNumber;
      party = r.poSupplier ?? "";
      day = r.poDate ?? day;
      to = `/purchases?po=${r.refId}`;
    } else if (r.saleNo) {
      ref = r.saleNo;
      party = r.saleCustomer ?? "";
      day = r.saleDate ?? day;
      to = `/bills/${r.refId}`;
    } else if (r.retNo) {
      ref = `Return on ${r.retNo}`;
      party = r.retCustomer ?? "";
      day = r.retDate ?? day;
      to = r.retSaleId ? `/bills/${r.retSaleId}` : null;
    } else if (r.srSupplier) {
      party = r.srSupplier;
      day = r.srDate ?? day;
    }
    return {
      id: r.id,
      day,
      kind: r.reason,
      ref,
      party,
      to,
      batchId: r.batchId,
      batchNo: r.batchNo,
      qtyIn: r.qty > 0 ? r.qty : 0,
      qtyOut: r.qty < 0 ? -r.qty : 0,
      balance,
    };
  });
  return { product, rows: out };
}
