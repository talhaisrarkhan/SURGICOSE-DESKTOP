/**
 * Wholesalers, purchase orders, receiving stock, payments, refunds and returns to wholesalers
 * (brief §5 and §6.6). Every write function takes a transaction and is synchronous; the caller
 * runs it inside one `db.transaction` (rule 2).
 *
 * Amount owed to a wholesaler = openingBalance + received purchase totals − stock returned to
 * them (at batch cost) − payments out + refunds they paid back. Below zero, they owe you.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Ageing, PoDetail, PoRow, PickProduct, ReturnableBatch, SupplierCard, SupplierReturnRow, OrderSuggestion } from "@shared/api";
import { addDays, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { DEFAULT_MARKUP_PCT, formatRs, markupToWholeRupee, type Paisa } from "@shared/money";
import type { MoneyInput, NewPoInput, ReceiveInput, SupplierReturnInput, SupplierInput } from "@shared/schemas";
import { NOT_RECORDED } from "@shared/stock";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { audit, diff } from "./audit";
import { moveStock } from "./stock-moves";

const nowIso = () => new Date().toISOString();

/* ------------------------------------------------------------ balances */

const S = `"suppliers"."id"`;
const receivedTotal = sql.raw(`coalesce((select sum(pl.qty_received * pl.rate) from purchase_lines pl join purchase_orders po on po.id = pl.purchase_order_id
  where po.supplier_id = ${S} and po.status = 'received'), 0)`);
const paidOut = sql.raw(`coalesce((select sum(p.amount) from payments p where p.direction = 'out' and p.supplier_id = ${S}), 0)`);
const returnedOut = sql.raw(`coalesce((select sum(r.total) from supplier_returns r where r.supplier_id = ${S}), 0)`);
const refundedIn = sql.raw(`coalesce((select sum(r.amount) from supplier_refunds r where r.supplier_id = ${S}), 0)`);
const openOrders = sql.raw(`(select count(*) from purchase_orders po where po.supplier_id = ${S} and po.status = 'ordered')`);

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
    })
    .from(t.suppliers)
    .orderBy(sql`lower(${t.suppliers.name})`)
    .all();
  const bills = db.all<{ supplier_id: string; date: IsoDay; total: number }>(sql`
    select po.supplier_id, po.received_date as date, sum(pl.qty_received * pl.rate) as total
    from purchase_orders po join purchase_lines pl on pl.purchase_order_id = po.id
    where po.status = 'received'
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
  return { id, message: `${cur.name} deleted. You can restore them from the deleted list.` };
}

export function restoreSupplier(tx: Tx, id: string) {
  const cur = getSupplier(tx, id);
  if (!cur.deletedAt) return { id, message: `${cur.name} is not deleted` };
  assertNameFree(tx, cur.name, id);
  tx.update(t.suppliers).set({ deletedAt: null }).where(eq(t.suppliers.id, id)).run();
  audit(tx, { action: "supplier.restore", entity: "supplier", entityId: id, after: { name: cur.name } });
  return { id, message: `${cur.name} restored` };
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
    })
    .from(t.purchaseOrders)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.purchaseOrders.supplierId))
    .orderBy(sql`case when ${t.purchaseOrders.status} = 'ordered' then 0 else 1 end`, desc(t.purchaseOrders.date), desc(sql`cast(substr(${t.purchaseOrders.number}, 4) as integer)`))
    .limit(limit)
    .all();
}

export function purchaseOrderDetail(db: DbOrTx, id: string): PoDetail | null {
  const po = db
    .select({ po: t.purchaseOrders, supplierName: t.suppliers.name })
    .from(t.purchaseOrders)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.purchaseOrders.supplierId))
    .where(eq(t.purchaseOrders.id, id))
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
    .select({ productId: t.batches.productId, batchNo: t.batches.batchNo, mfgDate: t.batches.mfgDate, expiryDate: t.batches.expiryDate })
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
  if (!po) throw new UserError("Order not found");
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
  assertNotFuture(v.date, today);
  const lines = v.lines.filter((l) => l.qty > 0);
  if (!lines.length) throw new UserError("Enter how many of at least one item you are sending back");
  const ids = lines.map((l) => l.batchId);
  if (new Set(ids).size !== ids.length) throw new UserError("The same batch is listed twice.");
  const s = getSupplier(tx, v.supplierId);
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
    if (x.b.status === "written_off") throw new UserError(`${x.name}, batch ${x.b.batchNo}, was written off`);
    if (l.qty > x.b.qtyOnHand) throw new UserError(`${x.name}, batch ${x.b.batchNo}: only ${x.b.qtyOnHand} in stock`, `qty.${l.batchId}`);
    total += l.qty * x.b.cost;
  }
  const ret = tx.insert(t.supplierReturns).values({ supplierId: s.id, date: v.date, total, note: v.note }).returning({ id: t.supplierReturns.id }).get();
  for (const l of lines) {
    const x = byId.get(l.batchId)!;
    tx.insert(t.supplierReturnLines).values({ returnId: ret.id, batchId: l.batchId, qty: l.qty, rate: x.b.cost }).run();
    moveStock(tx, { batchId: l.batchId, qty: -l.qty, reason: "supplier_return", refTable: "supplier_returns", refId: ret.id, note: v.note || null });
  }
  const units = lines.reduce((a, l) => a + l.qty, 0);
  audit(tx, { action: "supplier.return", entity: "supplier_return", entityId: ret.id, after: { supplier: s.name, date: v.date, units, total, lines } });
  const owedAfter = supplierBalance(tx, s.id);
  return {
    id: ret.id,
    units,
    total,
    owedAfter,
    message: `Sent ${units} back to ${s.name}, ${formatRs(total)} off. ${owedAfter < 0 ? `They owe you ${formatRs(-owedAfter)}.` : `You owe them ${formatRs(owedAfter)}.`}`,
  };
}

/** Past returns to wholesalers, newest first. */
export function listSupplierReturns(db: DbOrTx, limit = 100): SupplierReturnRow[] {
  return db
    .select({
      id: t.supplierReturns.id,
      date: t.supplierReturns.date,
      total: t.supplierReturns.total,
      note: t.supplierReturns.note,
      supplierName: t.suppliers.name,
      units: sql<number>`(select coalesce(sum(l.qty), 0) from supplier_return_lines l where l.return_id = "supplier_returns"."id")`,
    })
    .from(t.supplierReturns)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierReturns.supplierId))
    .orderBy(desc(t.supplierReturns.date), desc(t.supplierReturns.createdAt))
    .limit(limit)
    .all();
}

/** Products below their minimum, suggested at twice the minimum (§6.6). */
export function lowStockSuggestions(db: DbOrTx, today: IsoDay): OrderSuggestion[] {
  const rows = db.all<{ id: string; name: string; sku: string; unit: string; cost: number; min_stock: number; sellable: number }>(sql`
    select p.id, p.name, p.sku, p.unit, p.cost_price as cost, p.min_stock,
      coalesce((select sum(b.qty_on_hand) from batches b
        where b.product_id = p.id and b.status = 'ok' and b.qty_on_hand > 0
          and (b.expiry_date is null or b.expiry_date > ${today})), 0) as sellable
    from products p
    where p.deleted_at is null and p.min_stock > 0
    order by lower(p.name)`);
  return rows.filter((r) => r.sellable < r.min_stock).map((r) => ({ productId: r.id, name: r.name, sku: r.sku, unit: r.unit, rate: r.cost, qty: r.min_stock * 2, inStock: r.sellable }));
}

/** Every product, for the order form's item picker. */
export function productPickList(db: DbOrTx): PickProduct[] {
  return db
    .select({ id: t.products.id, name: t.products.name, sku: t.products.sku, unit: t.products.unit, cost: t.products.costPrice, minStock: t.products.minStock })
    .from(t.products)
    .where(isNull(t.products.deletedAt))
    .orderBy(sql`lower(${t.products.name})`)
    .all();
}
