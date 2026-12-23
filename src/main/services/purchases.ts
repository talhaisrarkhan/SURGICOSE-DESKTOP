/**
 * Wholesalers, purchase orders, receiving stock, payments, refunds and returns to wholesalers
 * (brief §5 and §6.6). Every write function takes a transaction and is synchronous; the caller
 * runs it inside one `db.transaction` (rule 2).
 *
 * Amount owed to a wholesaler = openingBalance + received purchase totals − stock returned to
 * them (at batch cost) − payments out + refunds they paid back. Below zero, they owe you.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Ageing, PoDetail, PoRow, PickProduct, ReturnableBatch, SupplierCard, SupplierReturnRow, OrderSuggestion, StatementRow } from "@shared/api";
import { addDays, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { DEFAULT_MARKUP_PCT, formatRs, markupToWholeRupee, type Paisa } from "@shared/money";
import type { MoneyInput, NewPoInput, PurchaseInput, ReceiveInput, SupplierReturnInput, SupplierInput } from "@shared/schemas";
import { NOT_RECORDED } from "@shared/stock";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { audit, diff } from "./audit";
import { runningStatement } from "./customers";
import { setDocStock, type WantedMove } from "./doc-stock";
import { paymentsOf } from "./money";
import { moveStock } from "./stock-moves";

const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------ balances */

const S = `"suppliers"."id"`;
const receivedTotal = sql.raw(`coalesce((select sum(pl.qty_received * pl.rate) from purchase_lines pl join purchase_orders po on po.id = pl.purchase_order_id
  where po.supplier_id = ${S} and po.status = 'received' and po.deleted_at is null), 0)`);
const paidOut = sql.raw(`coalesce((select sum(p.amount) from payments p where p.direction = 'out' and p.supplier_id = ${S} and p.deleted_at is null), 0)`);
const returnedOut = sql.raw(`coalesce((select sum(r.total) from supplier_returns r where r.supplier_id = ${S} and r.deleted_at is null), 0)`);
const refundedIn = sql.raw(`coalesce((select sum(r.amount) from supplier_refunds r where r.supplier_id = ${S} and r.deleted_at is null), 0)`);
const lastPurchase = sql.raw(`(select max(coalesce(po.received_date, po.date)) from purchase_orders po where po.supplier_id = ${S} and po.deleted_at is null)`);
const openOrders = sql.raw(`(select count(*) from purchase_orders po where po.supplier_id = ${S} and po.status = 'ordered' and po.deleted_at is null)`);

/**
 * Every wholesaler (deleted ones too) with what you owe and how old it is. Payments and
 * returns clear the oldest received bills first, minus any refunds; a positive opening
 * balance counts as over 60 days (§5).
 */
export function listSuppliers(db: DbOrTx, today: IsoDay): SupplierCard[] {
  const rows = db
    .select({
      s: t.suppliers,
      purchased: sql<number>`${receivedTotal}`,
      returned: sql<number>`${returnedOut}`,
      paid: sql<number>`${paidOut}`,
      refunded: sql<number>`${refundedIn}`,
      openOrders: sql<number>`${openOrders}`,
      lastPurchase: sql<string | null>`${lastPurchase}`,
    })
    .from(t.suppliers)
    .orderBy(sql`lower(${t.suppliers.name})`)
    .all();
  const bills = db.all<{ supplier_id: string; date: IsoDay; total: number }>(sql`
    select po.supplier_id, po.received_date as date, sum(pl.qty_received * pl.rate) as total
    from purchase_orders po join purchase_lines pl on pl.purchase_order_id = po.id
    where po.status = 'received' and po.deleted_at is null
    group by po.id
    having sum(pl.qty_received * pl.rate) > 0
    order by po.received_date, po.updated_at`);
  const billsOf = new Map<string, { date: IsoDay | null; owed: number }[]>();
  for (const b of bills) billsOf.set(b.supplier_id, [...(billsOf.get(b.supplier_id) ?? []), { date: b.date, owed: b.total }]);
  return rows.map((r) => {
    const owed = r.s.openingBalance + r.purchased - r.returned - r.paid + r.refunded;
    const items = [...(r.s.openingBalance > 0 ? [{ date: null, owed: r.s.openingBalance }] : []), ...(billsOf.get(r.s.id) ?? [])];
    // Credit held against bills: payments, returns and a negative opening balance; refunds give some back.
    const credit = r.paid + r.returned + Math.max(0, -r.s.openingBalance) - r.refunded;
    return {
      id: r.s.id,
      name: r.s.name,
      address: r.s.address,
      phone: r.s.phone,
      openingBalance: r.s.openingBalance,
      deleted: r.s.deletedAt !== null,
      purchased: r.purchased,
      returned: r.returned,
      paid: r.paid,
      refunded: r.refunded,
      owed,
      openOrders: r.openOrders,
      lastPurchase: r.lastPurchase,
      ageing: ageOldestFirst(items, credit, today),
    };
  });
}

/** Clears the oldest items first with `credit`, then buckets what is left by age. */
export function ageOldestFirst(items: { date: IsoDay | null; owed: number }[], credit: number, today: IsoDay): Ageing {
  let pool = Math.max(0, credit);
  const cut30 = addDays(today, -30);
  const cut60 = addDays(today, -60);
  const a: Ageing = { d0to30: 0, d31to60: 0, over60: 0 };
  for (const it of items) {
    const use = Math.min(pool, it.owed);
    pool -= use;
    const left = it.owed - use;
    if (left <= 0) continue;
    if (it.date === null || it.date < cut60) a.over60 += left;
    else if (it.date < cut30) a.d31to60 += left;
    else a.d0to30 += left;
  }
  return a;
}

export function supplierBalance(db: DbOrTx, supplierId: string): number {
  const r = db
    .select({ owed: sql<number>`"suppliers"."opening_balance" + ${receivedTotal} - ${returnedOut} - ${paidOut} + ${refundedIn}` })
    .from(t.suppliers)
    .where(eq(t.suppliers.id, supplierId))
    .get();
  if (!r) throw new UserError("Wholesaler not found");
  return r.owed;
}

/* ----------------------------------------------------------- wholesalers */

function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  const dup = tx
    .select({ id: t.suppliers.id })
    .from(t.suppliers)
    .where(and(sql`lower(${t.suppliers.name}) = lower(${name})`, isNull(t.suppliers.deletedAt), exceptId ? sql`${t.suppliers.id} <> ${exceptId}` : undefined))
    .get();
  if (dup) throw new UserError("A wholesaler with this name already exists", "name");
}

function getSupplier(tx: Tx, id: string) {
  const s = tx.select().from(t.suppliers).where(eq(t.suppliers.id, id)).get();
  if (!s) throw new UserError("Wholesaler not found");
  return s;
}

export function createSupplier(tx: Tx, v: SupplierInput) {
  assertNameFree(tx, v.name);
  const s = tx.insert(t.suppliers).values(v).returning().get();
  audit(tx, { action: "supplier.create", entity: "supplier", entityId: s.id, after: v });
  return { id: s.id, message: `${s.name} added` };
}

export function updateSupplier(tx: Tx, id: string, v: SupplierInput) {
  const cur = getSupplier(tx, id);
  assertNameFree(tx, v.name, id);
  const d = diff(cur, v);
  if (!d.changed) return { id, message: "Nothing changed" };
  tx.update(t.suppliers)
    .set({ ...v, updatedAt: nowIso() })
    .where(eq(t.suppliers.id, id))
    .run();
  audit(tx, { action: "supplier.update", entity: "supplier", entityId: id, before: d.before, after: d.after });
  return { id, message: `${v.name} saved` };
}

/** Soft delete: history stays, dues still count, and it can be restored (§5). */
export function deleteSupplier(tx: Tx, id: string) {
  const cur = getSupplier(tx, id);
  if (cur.deletedAt) return { id, message: `${cur.name} was already deleted` };
  tx.update(t.suppliers).set({ deletedAt: nowIso() }).where(eq(t.suppliers.id, id)).run();
  audit(tx, { action: "supplier.delete", entity: "supplier", entityId: id, before: { name: cur.name, owed: supplierBalance(tx, id) } });
  return { id, message: `${cur.name} deleted` };
}

export function restoreSupplier(tx: Tx, id: string) {
  const cur = getSupplier(tx, id);
  if (!cur.deletedAt) return { id, message: `${cur.name} is not deleted` };
  assertNameFree(tx, cur.name, id);
  tx.update(t.suppliers).set({ deletedAt: null }).where(eq(t.suppliers.id, id)).run();
  audit(tx, { action: "supplier.restore", entity: "supplier", entityId: id, after: { name: cur.name } });
  return { id, message: `${cur.name} put back` };
}

/* ------------------------------------------------------------- payments */

const assertNotFuture = (date: IsoDay, today: IsoDay) => {
  if (date > today) throw new UserError("The date can't be in the future", "date");
};

/**
 * Pays a wholesaler. Paying more than you owe is allowed (an advance): the rest stays as
 * credit with them, shown as "They owe you", and their next bill uses it up.
 */
export function paySupplier(tx: Tx, v: MoneyInput, today: IsoDay) {
  assertNotFuture(v.date, today);
  const s = getSupplier(tx, v.supplierId);
  const owed = supplierBalance(tx, s.id);
  const p = tx
    .insert(t.payments)
    .values({ direction: "out", supplierId: s.id, amount: v.amount, method: v.method, date: v.date, note: v.note })
    .returning({ id: t.payments.id })
    .get();
  const advance = Math.max(0, v.amount - Math.max(0, owed));
  audit(tx, { action: "payment.pay", entity: "payment", entityId: p.id, after: { supplier: s.name, ...v, advance } });
  const after = owed - v.amount;
  return {
    id: p.id,
    owedAfter: after,
    message: after < 0 ? `Paid ${s.name} ${formatRs(v.amount)}. They now owe you ${formatRs(-after)}.` : `Paid ${s.name} ${formatRs(v.amount)}. You owe them ${formatRs(after)}.`,
  };
}

/** Money a wholesaler hands back. Only up to what they owe you, so it can't become a new debt. */
export function receiveSupplierRefund(tx: Tx, v: MoneyInput, today: IsoDay) {
  assertNotFuture(v.date, today);
  const s = getSupplier(tx, v.supplierId);
  const credit = -supplierBalance(tx, s.id);
  if (credit <= 0) throw new UserError(`${s.name} doesn't owe you anything`, "amount");
  if (v.amount > credit) throw new UserError(`They only owe you ${formatRs(credit)}`, "amount");
  const r = tx
    .insert(t.supplierRefunds)
    .values({ supplierId: s.id, amount: v.amount, method: v.method, date: v.date, note: v.note })
    .returning({ id: t.supplierRefunds.id })
    .get();
  audit(tx, { action: "payment.refund_in", entity: "supplier_refund", entityId: r.id, after: { supplier: s.name, ...v } });
  const left = credit - v.amount;
  return { id: r.id, message: `Recorded ${formatRs(v.amount)} from ${s.name}.${left ? ` They still owe you ${formatRs(left)}.` : ""}` };
}

/* ------------------------------------------------------- purchase orders */

const poTotal = sql<number>`coalesce((
  select sum(case when "purchase_orders"."status" = 'received' then pl.qty_received else pl.qty_ordered end * pl.rate)
  from purchase_lines pl where pl.purchase_order_id = "purchase_orders"."id"), 0)`;
const poItems = sql<number>`(select count(*) from purchase_lines pl where pl.purchase_order_id = "purchase_orders"."id")`;

export function listPurchaseOrders(db: DbOrTx, limit = 300): PoRow[] {
  return db
    .select({
      id: t.purchaseOrders.id,
      number: t.purchaseOrders.number,
      supplierId: t.purchaseOrders.supplierId,
      supplierName: t.suppliers.name,
      date: t.purchaseOrders.date,
      status: t.purchaseOrders.status,
      billRef: t.purchaseOrders.billRef,
      receivedDate: t.purchaseOrders.receivedDate,
      items: poItems,
      total: poTotal,
      products: sql<string>`(select coalesce(group_concat(p.name, ', '), '') from purchase_lines pl join products p on p.id = pl.product_id where pl.purchase_order_id = "purchase_orders"."id")`,
    })
    .from(t.purchaseOrders)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.purchaseOrders.supplierId))
    .where(isNull(t.purchaseOrders.deletedAt))
    .orderBy(sql`case when ${t.purchaseOrders.status} = 'ordered' then 0 else 1 end`, desc(t.purchaseOrders.date), desc(sql`cast(substr(${t.purchaseOrders.number}, 4) as integer)`))
    .limit(limit)
    .all();
}

export function purchaseOrderDetail(db: DbOrTx, id: string): PoDetail | null {
  const po = db
    .select({ po: t.purchaseOrders, supplierName: t.suppliers.name })
    .from(t.purchaseOrders)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.purchaseOrders.supplierId))
    .where(and(eq(t.purchaseOrders.id, id), isNull(t.purchaseOrders.deletedAt)))
    .get();
  if (!po) return null;
  const lines = db
    .select({
      id: t.purchaseLines.id,
      productId: t.purchaseLines.productId,
      qtyOrdered: t.purchaseLines.qtyOrdered,
      qtyReceived: t.purchaseLines.qtyReceived,
      rate: t.purchaseLines.rate,
      productName: t.products.name,
      sku: t.products.sku,
      unit: t.products.unit,
      hasExpiry: t.products.hasExpiry,
    })
    .from(t.purchaseLines)
    .innerJoin(t.products, eq(t.products.id, t.purchaseLines.productId))
    .where(eq(t.purchaseLines.purchaseOrderId, id))
    .orderBy(sql`lower(${t.products.name})`)
    .all();
  const bs = db
    .select({ id: t.batches.id, productId: t.batches.productId, batchNo: t.batches.batchNo, mfgDate: t.batches.mfgDate, expiryDate: t.batches.expiryDate, left: t.batches.qtyOnHand })
    .from(t.batches)
    .where(eq(t.batches.purchaseOrderId, id))
    .all();
  const byProduct = new Map(bs.map((b) => [b.productId, b]));
  const received = po.po.status === "received";
  const items = lines.map((l) => ({ ...l, batch: byProduct.get(l.productId) ?? null }));
  return {
    id: po.po.id,
    number: po.po.number,
    supplierId: po.po.supplierId,
    supplierName: po.supplierName,
    date: po.po.date,
    status: po.po.status,
    billRef: po.po.billRef,
    receivedDate: po.po.receivedDate,
    lines: items,
    total: items.reduce((s, l) => s + (received ? l.qtyReceived : l.qtyOrdered) * l.rate, 0),
  };
}

/** Creates an open order. Its number (PO-n) is allocated from settings in the same transaction. */
export function createPurchaseOrder(tx: Tx, v: NewPoInput, today: IsoDay) {
  assertNotFuture(v.date, today);
  if (!v.lines.length) throw new UserError("Add at least one item");
  const ids = v.lines.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) throw new UserError("The same item is on the order twice. Change its quantity instead.");
  const s = tx.select().from(t.suppliers).where(eq(t.suppliers.id, v.supplierId)).get();
  if (!s || s.deletedAt) throw new UserError("Choose a wholesaler", "supplierId");
  const found = tx
    .select({ id: t.products.id })
    .from(t.products)
    .where(and(inArray(t.products.id, ids), isNull(t.products.deletedAt)))
    .all();
  if (found.length !== ids.length) throw new UserError("One of the items no longer exists. Close the order and open it again.");

  const number = `PO-${nextNumber(tx, "nextPurchaseNo")}`;
  const po = tx.insert(t.purchaseOrders).values({ number, supplierId: s.id, date: v.date, status: "ordered" }).returning().get();
  tx.insert(t.purchaseLines)
    .values(v.lines.map((l) => ({ purchaseOrderId: po.id, productId: l.productId, qtyOrdered: l.qty, rate: l.rate })))
    .run();
  audit(tx, { action: "purchase.order", entity: "purchase_order", entityId: po.id, after: { number, supplier: s.name, lines: v.lines.length } });
  return { id: po.id, message: `${number} saved for ${s.name}` };
}

/** Takes the next PO or invoice number and moves the counter on, gap-free (§5). */
export function nextNumber(tx: Tx, key: "nextPurchaseNo" | "nextInvoiceNo"): number {
  const r = tx
    .update(t.settings)
    .set({ [key]: sql`${t.settings[key]} + 1` })
    .where(eq(t.settings.id, 1))
    .returning({ n: t.settings[key] })
    .get();
  if (!r) throw new Error("settings row missing");
  return r.n - 1;
}

/**
 * Receives an open order in ONE transaction: each line with stock becomes a batch with a
 * `purchase` stock move; the order is marked received, which adds its total to what is owed.
 * Each product's cost becomes the latest rate received (§5).
 */
export function receivePurchaseOrder(tx: Tx, v: ReceiveInput, today: IsoDay) {
  const po = tx.select().from(t.purchaseOrders).where(eq(t.purchaseOrders.id, v.id)).get();
  if (!po || po.deletedAt) throw new UserError("Order not found");
  if (po.status !== "ordered") throw new UserError(`${po.number} was already received`);
  assertNotFuture(v.date, today);

  const lines = tx
    .select({ line: t.purchaseLines, name: t.products.name, hasExpiry: t.products.hasExpiry })
    .from(t.purchaseLines)
    .innerJoin(t.products, eq(t.products.id, t.purchaseLines.productId))
    .where(eq(t.purchaseLines.purchaseOrderId, po.id))
    .all();
  const input = new Map(v.lines.map((l) => [l.lineId, l]));
  if (input.size !== lines.length || lines.some((l) => !input.has(l.line.id))) throw new UserError("The order changed. Close it and open it again.");

  let units = 0;
  const costChanges: { productId: string; name: string; from: Paisa; to: Paisa; belowSale: boolean }[] = [];
  for (const { line, name, hasExpiry } of lines) {
    const r = input.get(line.id)!;
    const field = (f: string) => `lines.${line.id}.${f}`;
    if (r.qtyReceived > 0) {
      if (hasExpiry && !r.expiryDate) throw new UserError(`${name}: enter the expiry date`, field("expiryDate"));
      if (hasExpiry && !r.mfgDate) throw new UserError(`${name}: enter the made-on date`, field("mfgDate"));
      if (r.expiryDate && r.expiryDate <= today) throw new UserError(`${name}: the expiry date has already passed`, field("expiryDate"));
      if (r.mfgDate && r.mfgDate > today) throw new UserError(`${name}: the made-on date can't be in the future`, field("mfgDate"));
      if (r.mfgDate && r.expiryDate && r.expiryDate <= r.mfgDate) throw new UserError(`${name}: the expiry date must be after the made-on date`, field("expiryDate"));
    }
    tx.update(t.purchaseLines).set({ qtyReceived: r.qtyReceived, rate: r.rate, updatedAt: nowIso() }).where(eq(t.purchaseLines.id, line.id)).run();
    if (r.qtyReceived === 0) continue;

    const b = tx
      .insert(t.batches)
      .values({
        productId: line.productId,
        batchNo: r.batchNo.trim() || NOT_RECORDED,
        mfgDate: r.mfgDate,
        expiryDate: r.expiryDate,
        qtyOnHand: 0,
        cost: r.rate,
        supplierId: po.supplierId,
        purchaseOrderId: po.id,
      })
      .returning({ id: t.batches.id })
      .get();
    moveStock(tx, { batchId: b.id, qty: r.qtyReceived, reason: "purchase", refTable: "purchase_orders", refId: po.id });
    // An expiry on a product that wasn't tracked turns tracking on, so expiry lists include it.
    if (r.expiryDate && !hasExpiry) tx.update(t.products).set({ hasExpiry: true }).where(eq(t.products.id, line.productId)).run();
    units += r.qtyReceived;
    const change = updateCostFromReceipt(tx, line.productId, r.rate);
    if (change) costChanges.push({ ...change, name });
  }
  if (units === 0) throw new UserError("Nothing was received. Enter the quantity that arrived.");

  tx.update(t.purchaseOrders).set({ status: "received", billRef: v.billRef, receivedDate: v.date, updatedAt: nowIso() }).where(eq(t.purchaseOrders.id, po.id)).run();
  const total = v.lines.reduce((s, l) => s + l.qtyReceived * l.rate, 0);
  audit(tx, { action: "purchase.receive", entity: "purchase_order", entityId: po.id, after: { number: po.number, billRef: v.billRef, units, total } });
  const below = costChanges.filter((c) => c.belowSale).map((c) => c.name);
  return {
    id: po.id,
    units,
    total,
    costChanges,
    message:
      `${po.number} received: ${units} units, ${formatRs(total)}.` +
      (below.length ? ` Check the sale price of ${below.join(", ")}: it is now below cost.` : ""),
    warn: below.length > 0,
  };
}

/**
 * The product's cost becomes the latest rate paid. Sale prices stay, unless they are still the
 * automatic estimate (cost + 15%), which is then worked out again from the new cost. Profit is
 * unaffected: each batch keeps the cost it was bought at, and sales copy that.
 */
function updateCostFromReceipt(tx: Tx, productId: string, rate: Paisa) {
  const p = tx.select().from(t.products).where(eq(t.products.id, productId)).get();
  if (!p || p.costPrice === rate) return null;
  const next: { costPrice: number; hospitalPrice?: number; pharmacyPrice?: number } = { costPrice: rate };
  if (p.priceIsEstimate) {
    next.hospitalPrice = markupToWholeRupee(rate, DEFAULT_MARKUP_PCT);
    next.pharmacyPrice = markupToWholeRupee(rate, DEFAULT_MARKUP_PCT);
  }
  tx.update(t.products)
    .set({ ...next, updatedAt: nowIso() })
    .where(eq(t.products.id, productId))
    .run();
  const before = { costPrice: p.costPrice, ...(p.priceIsEstimate ? { hospitalPrice: p.hospitalPrice, pharmacyPrice: p.pharmacyPrice } : {}) };
  audit(tx, { action: "product.price_change", entity: "product", entityId: productId, before, after: { ...next, reason: "received" } });
  const hospital = next.hospitalPrice ?? p.hospitalPrice;
  const pharmacy = next.pharmacyPrice ?? p.pharmacyPrice;
  return { productId, from: p.costPrice, to: rate, belowSale: rate > hospital || rate > pharmacy };
}

/* ------------------------------------------------ one purchase, saved in one go */

const billName = (po: { billRef: string; number: string }) => po.billRef || po.number;

function livePurchase(tx: Tx, id: string) {
  const po = tx.select().from(t.purchaseOrders).where(eq(t.purchaseOrders.id, id)).get();
  if (!po || po.deletedAt) throw new UserError("This purchase was deleted. You can put it back from Deleted items.");
  return po;
}

/** Each product is on a purchase once, so a purchase has one batch per product. */
const purchaseBatches = (tx: Tx, poId: string) => new Map(tx.select().from(t.batches).where(eq(t.batches.purchaseOrderId, poId)).all().map((b) => [b.productId, b]));

/**
 * Saves a purchase from the one-page form: new or existing, already here or still on the way.
 *
 * - On the way: an order. No stock, nothing owed.
 * - Here: each line becomes a batch, and its total is owed. The first time it arrives, each
 *   product's cost becomes the rate paid; sale prices stay as the shop set them, unless they
 *   are still the automatic estimate.
 * - Changing one that is already here corrects the batches: quantity (never below what was
 *   already sold), batch number, expiry, wholesaler, and the rate, which also corrects the
 *   cost on bills that sold from it, so profit is right. Product prices are not touched.
 */
export function savePurchase(tx: Tx, v: PurchaseInput, today: IsoDay) {
  assertNotFuture(v.date, today);
  if (!v.lines.length) throw new UserError("Add at least one item");
  const ids = v.lines.map((l) => l.productId);
  if (new Set(ids).size !== ids.length) throw new UserError("The same item is listed twice. Change its quantity instead.");
  const cur = v.id ? livePurchase(tx, v.id) : null;
  const wasHere = cur?.status === "received";
  const here = v.status === "received";
  if (wasHere && !here) throw new UserError("This stock already arrived. Delete the purchase instead if it was a mistake.");
  const s = tx.select().from(t.suppliers).where(eq(t.suppliers.id, v.supplierId)).get();
  if (!s || (s.deletedAt && s.id !== cur?.supplierId)) throw new UserError("Choose a wholesaler", "supplierId");
  const oldLines = cur ? tx.select().from(t.purchaseLines).where(eq(t.purchaseLines.purchaseOrderId, cur.id)).all() : [];
  const lineOf = new Map(oldLines.map((l) => [l.productId, l]));
  const products = new Map(tx.select().from(t.products).where(inArray(t.products.id, ids)).all().map((p) => [p.id, p]));
  for (const l of v.lines) {
    const p = products.get(l.productId);
    if (!p || (p.deletedAt && !lineOf.has(p.id))) throw new UserError("One of the items no longer exists. Remove it and add it again.");
    if (here && !wasHere && l.expiryDate && l.expiryDate <= v.date) throw new UserError(`${p.name}: the expiry date has already passed`, `lines.${l.productId}.expiryDate`);
  }

  const head = { supplierId: s.id, billRef: v.billRef, status: v.status, receivedDate: here ? v.date : null, ...(cur && here && !wasHere ? {} : { date: v.date }) };
  let po: typeof t.purchaseOrders.$inferSelect;
  if (cur) po = tx.update(t.purchaseOrders).set(head).where(eq(t.purchaseOrders.id, cur.id)).returning().get()!;
  else
    po = tx
      .insert(t.purchaseOrders)
      .values({ number: `PO-${nextNumber(tx, "nextPurchaseNo")}`, ...head, date: v.date })
      .returning()
      .get();

  for (const l of v.lines) {
    const row = { qtyOrdered: wasHere ? (lineOf.get(l.productId)?.qtyOrdered ?? l.qty) : l.qty, qtyReceived: here ? l.qty : 0, rate: l.rate };
    const had = lineOf.get(l.productId);
    if (had) tx.update(t.purchaseLines).set(row).where(eq(t.purchaseLines.id, had.id)).run();
    else tx.insert(t.purchaseLines).values({ purchaseOrderId: po.id, productId: l.productId, ...row }).run();
  }
  const gone = oldLines.filter((l) => !ids.includes(l.productId));
  if (gone.length) tx.delete(t.purchaseLines).where(inArray(t.purchaseLines.id, gone.map((l) => l.id))).run();

  const costChanges: string[] = [];
  if (here) {
    const batchOf = purchaseBatches(tx, po.id);
    const moves: WantedMove[] = [];
    for (const l of v.lines) {
      const p = products.get(l.productId)!;
      const fields = { batchNo: l.batchNo || NOT_RECORDED, expiryDate: l.expiryDate, cost: l.rate, supplierId: s.id };
      const had = batchOf.get(l.productId);
      const batchId = had ? had.id : tx.insert(t.batches).values({ productId: l.productId, purchaseOrderId: po.id, qtyOnHand: 0, ...fields }).returning({ id: t.batches.id }).get().id;
      if (had) {
        tx.update(t.batches).set(fields).where(eq(t.batches.id, had.id)).run();
        if (had.cost !== l.rate) tx.update(t.saleLines).set({ unitCost: l.rate }).where(eq(t.saleLines.batchId, had.id)).run();
      }
      moves.push({ batchId, reason: "purchase", qty: l.qty });
      if (l.expiryDate && !p.hasExpiry) tx.update(t.products).set({ hasExpiry: true }).where(eq(t.products.id, p.id)).run();
      if (!wasHere && updateCostFromReceipt(tx, p.id, l.rate)?.belowSale) costChanges.push(p.name);
    }
    setDocStock(tx, "purchase_orders", po.id, moves, wasHere ? "Purchase changed" : null);
  }
  const total = v.lines.reduce((n, l) => n + l.qty * l.rate, 0);
  audit(tx, {
    action: !cur ? (here ? "purchase.receive" : "purchase.order") : here && !wasHere ? "purchase.receive" : "purchase.update",
    entity: "purchase_order",
    entityId: po.id,
    before: cur ? { ...cur, lines: oldLines } : undefined,
    after: { number: po.number, supplier: s.name, ...v, total },
  });
  const what = !cur ? (here ? "Purchase saved and stock added" : "Order saved") : here && !wasHere ? "Stock received" : "Purchase changed";
  return {
    id: po.id,
    message: `${what}: ${billName(po)}, ${formatRs(total)}.` + (costChanges.length ? ` Check the sale price of ${costChanges.join(", ")}: it is now below cost.` : ""),
    warn: costChanges.length > 0,
  };
}

/** Deletes a purchase. Its stock leaves the shelf (refused if some is already sold) and it is no longer owed. */
export function deletePurchase(tx: Tx, id: string) {
  const po = livePurchase(tx, id);
  setDocStock(tx, "purchase_orders", id, [], "Purchase deleted");
  tx.update(t.purchaseOrders).set({ deletedAt: nowIso() }).where(eq(t.purchaseOrders.id, id)).run();
  audit(tx, { action: "purchase.delete", entity: "purchase_order", entityId: id, before: { number: po.number, billRef: po.billRef, status: po.status } });
  return { id, message: `Purchase ${billName(po)} deleted` };
}

export function restorePurchase(tx: Tx, id: string) {
  const po = tx.select().from(t.purchaseOrders).where(eq(t.purchaseOrders.id, id)).get();
  if (!po?.deletedAt) throw new UserError("This purchase is not deleted");
  if (po.status === "received") {
    const batchOf = purchaseBatches(tx, id);
    const lines = tx.select().from(t.purchaseLines).where(eq(t.purchaseLines.purchaseOrderId, id)).all();
    setDocStock(tx, "purchase_orders", id, lines.filter((l) => l.qtyReceived > 0).map((l) => ({ batchId: batchOf.get(l.productId)!.id, reason: "purchase", qty: l.qtyReceived })), "Purchase put back");
  }
  tx.update(t.purchaseOrders).set({ deletedAt: null }).where(eq(t.purchaseOrders.id, id)).run();
  audit(tx, { action: "purchase.restore", entity: "purchase_order", entityId: id, after: { number: po.number } });
  return { id, message: `Purchase ${billName(po)} put back` };
}

/* ------------------------------------------------------ returns to wholesaler */

/** Batches from this wholesaler that still have stock to send back (expired or stopped too). */
export function returnableBatches(db: DbOrTx, supplierId: string): ReturnableBatch[] {
  return db
    .select({
      id: t.batches.id,
      batchNo: t.batches.batchNo,
      expiryDate: t.batches.expiryDate,
      qtyOnHand: t.batches.qtyOnHand,
      cost: t.batches.cost,
      status: t.batches.status,
      productName: t.products.name,
      sku: t.products.sku,
      unit: t.products.unit,
      poNumber: t.purchaseOrders.number,
    })
    .from(t.batches)
    .innerJoin(t.products, eq(t.products.id, t.batches.productId))
    .leftJoin(t.purchaseOrders, eq(t.purchaseOrders.id, t.batches.purchaseOrderId))
    .where(and(eq(t.batches.supplierId, supplierId), sql`${t.batches.qtyOnHand} > 0`, sql`${t.batches.status} <> 'written_off'`))
    .orderBy(sql`lower(${t.products.name})`, asc(t.batches.expiryDate))
    .all();
}

/**
 * Sends stock back to a wholesaler in ONE transaction: each line takes units out of one of their
 * batches (a `supplier_return` stock move) and lowers what you owe by qty × batch cost. It
 * affects neither profit nor cash.
 */
export function returnToSupplier(tx: Tx, v: SupplierReturnInput, today: IsoDay) {
  const r = writeSupplierReturn(tx, v, today, null);
  audit(tx, { action: "supplier.return", entity: "supplier_return", entityId: r.id, after: { supplier: r.supplier, date: v.date, units: r.units, total: r.total, lines: v.lines } });
  const owedAfter = supplierBalance(tx, v.supplierId);
  return {
    id: r.id,
    units: r.units,
    total: r.total,
    owedAfter,
    message: `Sent ${r.units} back to ${r.supplier}, ${formatRs(r.total)} off. ${owedAfter < 0 ? `They owe you ${formatRs(-owedAfter)}.` : `You owe them ${formatRs(owedAfter)}.`}`,
  };
}

function supplierReturn(tx: Tx, id: string) {
  const r = tx.select().from(t.supplierReturns).where(eq(t.supplierReturns.id, id)).get();
  if (!r) throw new UserError("Not found");
  return { r, lines: tx.select().from(t.supplierReturnLines).where(eq(t.supplierReturnLines.returnId, id)).all() };
}
const sentMoves = (lines: { batchId: string; qty: number }[]): WantedMove[] => lines.map((l) => ({ batchId: l.batchId, reason: "supplier_return", qty: -l.qty }));

export function updateSupplierReturn(tx: Tx, id: string, v: SupplierReturnInput, today: IsoDay) {
  const cur = supplierReturn(tx, id);
  if (cur.r.deletedAt) throw new UserError("This was deleted. You can put it back from Deleted items.");
  writeSupplierReturn(tx, { ...v, supplierId: cur.r.supplierId }, today, cur);
  audit(tx, { action: "supplier.return_update", entity: "supplier_return", entityId: id, before: { ...cur.r, lines: cur.lines }, after: v });
  return { id, message: "Stock sent back: changed" };
}

export function deleteSupplierReturn(tx: Tx, id: string) {
  const { r } = supplierReturn(tx, id);
  if (r.deletedAt) throw new UserError("This was already deleted");
  setDocStock(tx, "supplier_returns", id, [], "Deleted: stock sent back");
  tx.update(t.supplierReturns).set({ deletedAt: nowIso() }).where(eq(t.supplierReturns.id, id)).run();
  audit(tx, { action: "supplier.return_delete", entity: "supplier_return", entityId: id, before: { total: r.total, date: r.date } });
  return { id, message: "Stock sent back: deleted" };
}

export function restoreSupplierReturn(tx: Tx, id: string) {
  const { r, lines } = supplierReturn(tx, id);
  if (!r.deletedAt) throw new UserError("This is not deleted");
  setDocStock(tx, "supplier_returns", id, sentMoves(lines), r.note || null);
  tx.update(t.supplierReturns).set({ deletedAt: null }).where(eq(t.supplierReturns.id, id)).run();
  audit(tx, { action: "supplier.return_restore", entity: "supplier_return", entityId: id, after: { total: r.total } });
  return { id, message: "Stock sent back: put back" };
}

function writeSupplierReturn(tx: Tx, v: SupplierReturnInput, today: IsoDay, old: ReturnType<typeof supplierReturn> | null) {
  assertNotFuture(v.date, today);
  const lines = v.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new UserError("Enter how many of at least one item you are sending back");
  const ids = lines.map((l) => l.batchId);
  if (new Set(ids).size !== ids.length) throw new UserError("The same batch is listed twice.");
  const s = getSupplier(tx, v.supplierId);
  const own = new Map(old?.lines.map((l) => [l.batchId, l.qty]));
  const bs = tx
    .select({ b: t.batches, name: t.products.name })
    .from(t.batches)
    .innerJoin(t.products, eq(t.products.id, t.batches.productId))
    .where(inArray(t.batches.id, ids))
    .all();
  const byId = new Map(bs.map((x) => [x.b.id, x]));
  let total = 0;
  for (const l of lines) {
    const x = byId.get(l.batchId);
    if (!x || x.b.supplierId !== s.id) throw new UserError(`That batch did not come from ${s.name}.`);
    if (x.b.status === "written_off" && !own.has(l.batchId)) throw new UserError(`${x.name}, batch ${x.b.batchNo}, was written off`);
    const left = x.b.qtyOnHand + (own.get(l.batchId) ?? 0);
    if (l.qty > left) throw new UserError(`${x.name}, batch ${x.b.batchNo}: only ${left} in stock`, `qty.${l.batchId}`);
    total += l.qty * x.b.cost;
  }
  const head = { supplierId: s.id, date: v.date, total, note: v.note };
  let id: string;
  if (old) {
    id = old.r.id;
    tx.delete(t.supplierReturnLines).where(eq(t.supplierReturnLines.returnId, id)).run();
    tx.update(t.supplierReturns).set(head).where(eq(t.supplierReturns.id, id)).run();
  } else id = tx.insert(t.supplierReturns).values(head).returning({ id: t.supplierReturns.id }).get().id;
  for (const l of lines) tx.insert(t.supplierReturnLines).values({ returnId: id, batchId: l.batchId, qty: l.qty, rate: byId.get(l.batchId)!.b.cost }).run();
  setDocStock(tx, "supplier_returns", id, sentMoves(lines), v.note || null);
  return { id, total, supplier: s.name, units: lines.reduce((a, l) => a + l.qty, 0) };
}

/** A wholesaler's statement: what you bought, sent back and paid, with what you owe after each. */
export function supplierStatement(db: DbOrTx, id: string): StatementRow[] {
  const s = db.select().from(t.suppliers).where(eq(t.suppliers.id, id)).get();
  if (!s) throw new UserError("Wholesaler not found");
  const pos = db
    .select({ id: t.purchaseOrders.id, number: t.purchaseOrders.number, billRef: t.purchaseOrders.billRef, date: sql<IsoDay>`coalesce(${t.purchaseOrders.receivedDate}, ${t.purchaseOrders.date})`, at: t.purchaseOrders.createdAt, total: poTotal })
    .from(t.purchaseOrders)
    .where(and(eq(t.purchaseOrders.supplierId, id), eq(t.purchaseOrders.status, "received"), isNull(t.purchaseOrders.deletedAt)))
    .all();
  const rets = db.select().from(t.supplierReturns).where(and(eq(t.supplierReturns.supplierId, id), isNull(t.supplierReturns.deletedAt))).all();
  const backs = db.select().from(t.supplierRefunds).where(and(eq(t.supplierRefunds.supplierId, id), isNull(t.supplierRefunds.deletedAt))).all();
  const row = { saleId: null, bill: 0, paid: 0 };
  const note = (x: { note: string }) => (x.note ? `, ${x.note}` : "");
  return runningStatement(s.openingBalance, [
    ...pos.map((p) => ({ ...row, kind: "purchase" as const, id: p.id, date: p.date, at: p.at, entry: `Purchase ${billName(p)}`, bill: p.total })),
    ...rets.map((r) => ({ ...row, kind: "sent_back" as const, id: r.id, date: r.date, at: r.createdAt, entry: `Stock sent back${note(r)}`, paid: r.total })),
    ...backs.map((r) => ({ ...row, kind: "payment" as const, id: r.id, date: r.date, at: r.createdAt, entry: `Money back from them, ${METHOD_WORD[r.method]}${note(r)}`, bill: r.amount })),
    ...paymentsOf(db, "supplierId", id).map((p) => ({ ...row, kind: "payment" as const, id: p.id, date: p.date, at: p.createdAt, entry: `You paid, ${METHOD_WORD[p.method]}${note(p)}`, paid: p.amount })),
  ]);
}
const METHOD_WORD = { cash: "cash", jazzcash: "JazzCash", bank: "bank" };

/** Past returns to wholesalers, newest first. */
export function listSupplierReturns(db: DbOrTx, limit = 300): SupplierReturnRow[] {
  const rows = db
    .select({
      id: t.supplierReturns.id,
      date: t.supplierReturns.date,
      total: t.supplierReturns.total,
      note: t.supplierReturns.note,
      supplierId: t.supplierReturns.supplierId,
      supplierName: t.suppliers.name,
      units: sql<number>`(select coalesce(sum(l.qty), 0) from supplier_return_lines l where l.return_id = "supplier_returns"."id")`,
    })
    .from(t.supplierReturns)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierReturns.supplierId))
    .where(isNull(t.supplierReturns.deletedAt))
    .orderBy(desc(t.supplierReturns.date), desc(t.supplierReturns.createdAt))
    .limit(limit)
    .all();
  const lines = db
    .select({ returnId: t.supplierReturnLines.returnId, batchId: t.supplierReturnLines.batchId, qty: t.supplierReturnLines.qty, name: t.products.name })
    .from(t.supplierReturnLines)
    .innerJoin(t.batches, eq(t.batches.id, t.supplierReturnLines.batchId))
    .innerJoin(t.products, eq(t.products.id, t.batches.productId))
    .where(inArray(t.supplierReturnLines.returnId, rows.map((r) => r.id)))
    .all();
  return rows.map((r) => ({ ...r, lines: lines.filter((l) => l.returnId === r.id) }));
}

/** Products below their minimum, enough to reach twice the minimum (§6.6), with who they were last bought from. */
export function lowStockSuggestions(db: DbOrTx, today: IsoDay): OrderSuggestion[] {
  const rows = db.all<{ id: string; name: string; sku: string; unit: string; cost: number; min_stock: number; sellable: number; supplier_id: string | null }>(sql`
    select p.id, p.name, p.sku, p.unit, p.cost_price as cost, p.min_stock,
      coalesce((select sum(b.qty_on_hand) from batches b
        where b.product_id = p.id and b.status = 'ok' and b.qty_on_hand > 0
          and (b.expiry_date is null or b.expiry_date > ${today})), 0) as sellable,
      (select po.supplier_id from purchase_lines pl join purchase_orders po on po.id = pl.purchase_order_id join suppliers s on s.id = po.supplier_id
        where pl.product_id = p.id and po.deleted_at is null and s.deleted_at is null
        order by coalesce(po.received_date, po.date) desc, po.created_at desc limit 1) as supplier_id
    from products p
    where p.deleted_at is null and p.min_stock > 0
    order by lower(p.name)`);
  const names = new Map(db.select({ id: t.suppliers.id, name: t.suppliers.name }).from(t.suppliers).all().map((x) => [x.id, x.name]));
  return rows
    .filter((r) => r.sellable < r.min_stock)
    .map((r) => ({ productId: r.id, name: r.name, sku: r.sku, unit: r.unit, rate: r.cost, qty: Math.max(1, r.min_stock * 2 - r.sellable), inStock: r.sellable, minStock: r.min_stock, supplierId: r.supplier_id, supplierName: r.supplier_id ? (names.get(r.supplier_id) ?? null) : null }));
}

/** Every product, for the order form's item picker. */
export function productPickList(db: DbOrTx): PickProduct[] {
  return db
    .select({ id: t.products.id, name: t.products.name, sku: t.products.sku, unit: t.products.unit, cost: t.products.costPrice, minStock: t.products.minStock, inStock: sql<number>`coalesce((select sum(b.qty_on_hand) from batches b where b.product_id = "products"."id" and b.status <> 'written_off'), 0)` })
    .from(t.products)
    .where(isNull(t.products.deletedAt))
    .orderBy(sql`lower(${t.products.name})`)
    .all();
}
