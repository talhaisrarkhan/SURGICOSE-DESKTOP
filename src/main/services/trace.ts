/**
 * Batch trace (brief §6.8) and labels (§6.9).
 *
 * A "batch" here means every batch row of one product with the same batch number (the
 * same rule Stop sale uses), except "Not recorded", which only ever means that one row.
 */
import { and, asc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import * as t from "../db/schema";
import type { LabelRow, Trace, TraceBatch, TraceHome, TraceStatus } from "@shared/api";
import { isExpired, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { parseScan } from "@shared/sale";
import { isSellable, NOT_RECORDED } from "@shared/stock";

const listCols = {
  id: t.batches.id,
  productId: t.batches.productId,
  batchNo: t.batches.batchNo,
  mfgDate: t.batches.mfgDate,
  expiryDate: t.batches.expiryDate,
  qtyOnHand: t.batches.qtyOnHand,
  cost: t.batches.cost,
  status: t.batches.status,
  createdAt: t.batches.createdAt,
  productName: t.products.name,
  sku: t.products.sku,
  unit: t.products.unit,
  pharmacyPrice: t.products.pharmacyPrice,
};

const batchList = (db: DbOrTx) => db.select(listCols).from(t.batches).innerJoin(t.products, eq(t.products.id, t.batches.productId)).$dynamic();

export function statusOf(b: { status: string; expiryDate: IsoDay | null; qtyOnHand: number }, today: IsoDay): TraceStatus {
  if (b.status === "written_off") return "written_off";
  if (b.status === "stopped") return "stopped";
  if (b.qtyOnHand <= 0) return "sold_out";
  if (isExpired(b.expiryDate, today)) return "expired";
  return "for_sale";
}


/** With no search: stopped batches, and batches in stock with the earliest expiry first. */
export function traceHome(db: DbOrTx, limit = 150): TraceHome {
  const stopped = batchList(db)
    .where(and(eq(t.batches.status, "stopped"), isNull(t.products.deletedAt)))
    .orderBy(sql`lower(${t.products.name})`, asc(t.batches.batchNo))
    .all();
  const inStock = batchList(db)
    .where(and(eq(t.batches.status, "ok"), gt(t.batches.qtyOnHand, 0), isNull(t.products.deletedAt)))
    .orderBy(sql`${t.batches.expiryDate} is null`, asc(t.batches.expiryDate), sql`lower(${t.products.name})`)
    .limit(limit)
    .all();
  return { stopped, inStock };
}

/** "Type or scan a batch number": SKU/BATCH from a label, a batch number, or a product name or code. */
export function searchBatches(db: DbOrTx, query: string): TraceBatch[] {
  const q = query.trim();
  if (!q) return [];
  const scan = parseScan(q);
  if (scan) {
    const hit = batchList(db)
      .where(and(sql`lower(${t.products.sku}) = lower(${scan.sku})`, sql`lower(${t.batches.batchNo}) = lower(${scan.batchNo})`))
      .all();
    if (hit.length) return hit;
  }
  const like = `%${q.toLowerCase().replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  return batchList(db)
    .where(
      sql`(lower(${t.batches.batchNo}) like ${like} escape '\\' or lower(${t.products.name}) like ${like} escape '\\' or lower(${t.products.sku}) = lower(${q})) and ${t.batches.batchNo} <> ''`,
    )
    .orderBy(sql`lower(${t.batches.batchNo}) = lower(${q}) desc`, sql`lower(${t.products.name})`, sql`${t.batches.expiryDate} is null`, asc(t.batches.expiryDate))
    .limit(60)
    .all();
}

/** Same product + same batch number = one batch for tracing (not for "Not recorded"). */
export function groupKey(b: { productId: string; batchNo: string; id: string }) {
  return b.batchNo === NOT_RECORDED ? b.id : `${b.productId}|${b.batchNo.toLowerCase()}`;
}

function groupOf(db: DbOrTx, batchId: string) {
  const main = batchList(db).where(eq(t.batches.id, batchId)).get();
  if (!main) throw new UserError("Batch not found");
  if (main.batchNo === NOT_RECORDED) return { main, rows: [main] };
  const rows = batchList(db)
    .where(and(eq(t.batches.productId, main.productId), sql`lower(${t.batches.batchNo}) = lower(${main.batchNo})`))
    .orderBy(asc(t.batches.createdAt))
    .all();
  return { main, rows };
}

/** Everything about one batch: where it came from, what's left, and who received it. */
export function traceBatch(db: DbOrTx, batchId: string, today: IsoDay): Trace {
  const { main, rows } = groupOf(db, batchId);
  const ids = rows.map((r) => r.id);

  const sources = db
    .select({
      batchId: t.batches.id,
      supplier: t.suppliers.name,
      poId: t.purchaseOrders.id,
      poNumber: t.purchaseOrders.number,
      billRef: t.purchaseOrders.billRef,
      date: sql<IsoDay>`coalesce(${t.purchaseOrders.receivedDate}, ${t.purchaseOrders.date})`,
    })
    .from(t.batches)
    .leftJoin(t.suppliers, eq(t.suppliers.id, t.batches.supplierId))
    .leftJoin(t.purchaseOrders, and(eq(t.purchaseOrders.id, t.batches.purchaseOrderId), isNull(t.purchaseOrders.deletedAt)))
    .where(inArray(t.batches.id, ids))
    .all();

  const lines = db
    .select({
      customerId: t.customers.id,
      customer: t.customers.name,
      phone: sql<string>`coalesce(nullif(${t.customers.whatsapp}, ''), ${t.customers.phone})`,
      isWalkIn: t.customers.isWalkIn,
      saleId: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      qty: t.saleLines.qty,
      returned: sql<number>`coalesce((select sum(rl.qty) from return_lines rl join returns r on r.id = rl.return_id where rl.sale_line_id = ${t.saleLines.id} and r.deleted_at is null), 0)`,
    })
    .from(t.saleLines)
    .innerJoin(t.sales, eq(t.sales.id, t.saleLines.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .where(and(inArray(t.saleLines.batchId, ids), isNull(t.sales.deletedAt)))
    .orderBy(asc(t.sales.date), asc(t.sales.invoiceNo))
    .all();

  const byCustomer = new Map<string, Trace["recipients"][number]>();
  for (const l of lines) {
    const net = l.qty - l.returned;
    if (net <= 0) continue;
    const r = byCustomer.get(l.customerId) ?? { customerId: l.customerId, customer: l.customer, phone: l.phone, isWalkIn: l.isWalkIn, qty: 0, bills: [] };
    r.qty += net;
    if (!r.bills.some((b) => b.saleId === l.saleId)) r.bills.push({ saleId: l.saleId, invoiceNo: l.invoiceNo, date: l.date });
    byCustomer.set(l.customerId, r);
  }
  const recipients = [...byCustomer.values()].sort((a, b) => b.qty - a.qty || a.customer.localeCompare(b.customer));

  // The group's state: stopped if any row is stopped, else that of the main row.
  const inStock = rows.filter((r) => r.status !== "written_off").reduce((s, r) => s + r.qtyOnHand, 0);
  const anyStopped = rows.some((r) => r.status === "stopped");
  const status = anyStopped ? "stopped" : statusOf({ ...main, qtyOnHand: inStock }, today);

  return {
    batch: main,
    rows: rows.map((r) => ({ ...r, state: statusOf(r, today) })),
    sources: sources.filter((s) => s.supplier || s.poNumber),
    inStock,
    status,
    stopId: rows.find((r) => r.status === "ok")?.id ?? null,
    releaseId: rows.find((r) => r.status === "stopped")?.id ?? null,
    sellable: rows.filter((r) => isSellable(r, today)).length,
    sentOut: recipients.reduce((s, r) => s + r.qty, 0),
    recipients,
  };
}


/** One label per sellable batch (optionally only one batch group or one product). */
export function labelBatches(db: DbOrTx, today: IsoDay, only: { batchId?: string | null; productId?: string | null } = {}): LabelRow[] {
  const rows = only.batchId
    ? groupOf(db, only.batchId).rows
    : batchList(db)
        .where(and(eq(t.batches.status, "ok"), gt(t.batches.qtyOnHand, 0), isNull(t.products.deletedAt), only.productId ? eq(t.batches.productId, only.productId) : undefined))
        .orderBy(sql`lower(${t.products.name})`, sql`${t.batches.expiryDate} is null`, asc(t.batches.expiryDate))
        .all();
  return rows
    .filter((b) => isSellable(b, today))
    .map((b) => ({ id: b.id, productName: b.productName, batchNo: b.batchNo, expiryDate: b.expiryDate, qtyOnHand: b.qtyOnHand, price: b.pharmacyPrice, code: b.batchNo === NOT_RECORDED ? b.sku : `${b.sku}/${b.batchNo}` }));
}
