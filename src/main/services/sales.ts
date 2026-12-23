/**
 * Sales and customer returns. Each runs in ONE synchronous SQLite transaction (rule 2), which
 * also serialises bills: two quick sales can never both take the last unit (rule 3). Every
 * unit leaves or comes back through moveStock (rule 5), and the invoice number is taken
 * inside the transaction, so numbers are sequential with no gaps.
 * Bills and returns can be changed, deleted (they stay in the file, see bin.ts) and put back.
 */
import { and, asc, desc, eq, gt, inArray, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { BillDetail, BillsPage, LatestBill, PosData, PosProduct, ReturnRow, SaleEdit } from "@shared/api";
import { addDays, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { formatRs, percentOf, type Paisa } from "@shared/money";
import { billTotals, pickBatches, refundShare } from "@shared/sale";
import type { BillsQuery, ReturnInput, SaleInput } from "@shared/schemas";
import type { BatchLite } from "@shared/stock";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { markBilled } from "./catalog";
import { audit } from "./audit";
import { activeCustomers, customerBalance, customerKind } from "./customers";
import { setDocStock, type WantedMove } from "./doc-stock";
import { nextNumber } from "./purchases";

function posProducts(db: DbOrTx, where: SQL | undefined): PosProduct[] {
  return db
    .select({
      id: t.products.id,
      name: t.products.name,
      sku: t.products.sku,
      unit: t.products.unit,
      categoryId: t.products.categoryId,
      cost: t.products.costPrice,
      hospitalPrice: t.products.hospitalPrice,
      pharmacyPrice: t.products.pharmacyPrice,
      minStock: t.products.minStock,
      priceIsEstimate: t.products.priceIsEstimate,
      imageVersion: t.products.imageVersion,
      hasPhoto: sql<number>`exists(select 1 from product_images pi where pi.product_id = "products"."id")`,
    })
    .from(t.products)
    .where(where)
    .orderBy(sql`lower(${t.products.name})`)
    .all()
    .map((p) => ({ ...p, hasPhoto: !!p.hasPhoto }));
}

/** What the New sale screen needs, in one read. */
export function posData(db: DbOrTx, today: IsoDay): PosData {
  const products = posProducts(db, isNull(t.products.deletedAt));
  // Every batch still holding stock: the screen decides what is sellable today for the
  // preview, and createSale decides again when the bill is saved.
  const batches = db
    .select({
      id: t.batches.id,
      productId: t.batches.productId,
      batchNo: t.batches.batchNo,
      mfgDate: t.batches.mfgDate,
      expiryDate: t.batches.expiryDate,
      qtyOnHand: t.batches.qtyOnHand,
      cost: t.batches.cost,
      status: t.batches.status,
      createdAt: t.batches.createdAt,
    })
    .from(t.batches)
    .where(and(gt(t.batches.qtyOnHand, 0), ne(t.batches.status, "written_off")))
    .all();
  const categories = db
    .select({ id: t.categories.id, name: t.categories.name })
    .from(t.categories)
    .where(isNull(t.categories.deletedAt))
    .orderBy(asc(t.categories.sortOrder), asc(t.categories.name))
    .all();
  const s = db.select({ taxOn: t.settings.salesTaxEnabled, taxBp: t.settings.salesTaxRateBp, printOnSave: t.settings.printOnSave }).from(t.settings).get()!;
  return {
    today,
    products,
    batches,
    categories,
    customers: activeCustomers(db),
    taxBp: s.taxOn ? s.taxBp : null,
    printOnSave: s.printOnSave,
  };
}

/** The bill's stock: every line leaves its batch. */
const saleMoves = (lines: { batchId: string; qty: number }[]): WantedMove[] => lines.map((l) => ({ batchId: l.batchId, reason: "sale", qty: -l.qty }));

const nowIso = () => new Date().toISOString();
type SaleRow = typeof t.sales.$inferSelect;
type LineRow = typeof t.saleLines.$inferSelect;

export function createSale(tx: Tx, v: SaleInput, today: IsoDay) {
  const s = writeSale(tx, v, today, null);
  return { id: s.id, invoiceNo: s.invoiceNo, total: s.total, message: `${s.invoiceNo} saved, ${formatRs(s.total)}` };
}

/**
 * Changes a saved bill. It keeps its number; stock, the customer's balance and the reports
 * follow. Bills with returned items must have the return deleted first, because a return
 * points at the lines it took back.
 */
export function updateSale(tx: Tx, id: string, v: SaleInput & { date: IsoDay }, today: IsoDay) {
  const sale = liveSale(tx, id);
  assertNoReturns(tx, id, "edit");
  const lines = tx.select().from(t.saleLines).where(eq(t.saleLines.saleId, id)).all();
  const s = writeSale(tx, v, today, { sale, lines });
  audit(tx, { action: "sale.update", entity: "sale", entityId: id, before: { ...sale, lines }, after: v });
  return { id, invoiceNo: s.invoiceNo, total: s.total, message: `${s.invoiceNo} changed` };
}

function liveSale(tx: DbOrTx, id: string): SaleRow {
  const s = tx.select().from(t.sales).where(eq(t.sales.id, id)).get();
  if (!s || s.deletedAt) throw new UserError("This bill was deleted. You can put it back from Deleted items.");
  return s;
}

function assertNoReturns(tx: Tx, saleId: string, what: "edit" | "delete") {
  const r = tx.select({ id: t.returns.id }).from(t.returns).where(eq(t.returns.saleId, saleId)).all();
  const live = tx.select({ id: t.returns.id }).from(t.returns).where(and(eq(t.returns.saleId, saleId), isNull(t.returns.deletedAt))).get();
  if (live) throw new UserError(`Items from this bill were returned. Delete the return first, then ${what} the bill.`);
  // A deleted return still points at the old lines, so the lines can't be replaced under it.
  if (what === "edit" && r.length) for (const x of r) dropReturnLines(tx, x.id);
}

/** The bill's lines are about to be replaced: a deleted return on them can no longer be put back. */
function dropReturnLines(tx: Tx, returnId: string) {
  const lines = tx.delete(t.returnLines).where(eq(t.returnLines.returnId, returnId)).returning().all();
  if (lines.length) audit(tx, { action: "return.superseded", entity: "return", entityId: returnId, before: { lines } });
  tx.insert(t.binHidden).values({ refId: returnId, kind: "return" }).onConflictDoNothing().run();
}

/** The tax rate a saved bill was made with (bills keep the amount, not the rate). */
export function taxRateOf(s: Pick<SaleRow, "tax" | "subtotal" | "discount">, settingsBp: number): number | null {
  const net = s.subtotal - s.discount;
  if (s.tax <= 0 || net <= 0) return null;
  return percentOf(net, settingsBp) === s.tax ? settingsBp : Math.round((s.tax / net) * 10000);
}

function writeSale(tx: Tx, v: SaleInput & { date?: IsoDay }, today: IsoDay, old: { sale: SaleRow; lines: LineRow[] } | null): SaleRow {
  if (!v.lines.length) throw new UserError("The bill is empty");
  const date = old ? (v.date ?? old.sale.date) : today;
  if (date > today) throw new UserError("The date can't be in the future", "date");
  const customer = tx.select().from(t.customers).where(eq(t.customers.id, v.customerId)).get();
  if (!customer || (customer.deletedAt && customer.id !== old?.sale.customerId)) throw new UserError("Choose a customer", "customerId");
  if (v.method === "credit" && customer.isWalkIn) throw new UserError("The walk-in customer can't buy on credit. Choose or add the customer.", "method");
  if (v.method !== "credit" && v.advance) throw new UserError("An advance is only for credit bills", "advance");

  // What the bill already holds stays available to it: its products and its units.
  const oldProducts = new Set(old?.lines.map((l) => l.productId));
  const own = new Map<string, number>();
  for (const l of old?.lines ?? []) own.set(l.batchId, (own.get(l.batchId) ?? 0) + l.qty);

  const ids = [...new Set(v.lines.map((l) => l.productId))];
  const products = tx
    .select()
    .from(t.products)
    .where(inArray(t.products.id, ids))
    .all()
    .filter((p) => !p.deletedAt || oldProducts.has(p.id));
  if (products.length !== ids.length) throw new UserError("An item on the bill no longer exists. Remove it and try again.");
  const product = new Map(products.map((p) => [p.id, p]));

  const candidates: BatchLite[] = tx
    .select()
    .from(t.batches)
    .where(and(inArray(t.batches.productId, ids), or(and(eq(t.batches.status, "ok"), gt(t.batches.qtyOnHand, 0)), own.size ? inArray(t.batches.id, [...own.keys()]) : undefined)))
    .all();
  const byProduct = new Map<string, BatchLite[]>();
  for (const b of candidates) byProduct.set(b.productId, [...(byProduct.get(b.productId) ?? []), b]);

  // Pinned lines claim their batch before FEFO lines take what is left (same order as the screen).
  const order = v.lines.map((_, i) => i).sort((a, b) => Number(!!v.lines[b]!.batchId) - Number(!!v.lines[a]!.batchId) || a - b);
  const taken = new Map<string, number>();
  const out: { cart: number; productId: string; batch: BatchLite; qty: number; unitPrice: Paisa }[] = [];
  for (const i of order) {
    const l = v.lines[i]!;
    const p = product.get(l.productId)!;
    const r = pickBatches(byProduct.get(l.productId) ?? [], l.qty, today, { pinnedBatchId: l.batchId, taken, own });
    if (r.short > 0) {
      const have = l.qty - r.short;
      if (l.batchId) throw new UserError(`${p.name}: only ${have} ${p.unit} left in the chosen batch`);
      throw new UserError(have ? `${p.name}: only ${have} ${p.unit} can be sold (the rest is expired, stopped or sold)` : `${p.name} is out of stock`);
    }
    for (const pk of r.picks) out.push({ cart: i, productId: l.productId, batch: pk.batch, qty: pk.qty, unitPrice: l.unitPrice });
  }
  out.sort((a, b) => a.cart - b.cart); // keep the bill in the order it was rung up

  const cfg = tx.select().from(t.settings).get()!;
  const taxBp = old ? taxRateOf(old.sale, cfg.salesTaxRateBp) : cfg.salesTaxEnabled ? cfg.salesTaxRateBp : null;
  const amounts = out.map((o) => o.qty * o.unitPrice);
  const subtotal = amounts.reduce((a, b) => a + b, 0);
  if (v.discount > subtotal) throw new UserError("The discount is more than the bill", "discount");
  const totals = billTotals(amounts, v.discount, taxBp);
  if (v.method === "credit" && v.advance > totals.total) throw new UserError("The advance is more than the bill total", "advance");
  const row = {
    date,
    customerId: customer.id,
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    paidAtSale: v.method === "credit" ? v.advance : totals.total,
    paymentMethod: v.method,
    note: v.note,
  };

  let sale: SaleRow;
  if (old) {
    tx.delete(t.saleLines).where(eq(t.saleLines.saleId, old.sale.id)).run();
    sale = tx.update(t.sales).set(row).where(eq(t.sales.id, old.sale.id)).returning().get()!;
  } else {
    sale = tx
      .insert(t.sales)
      .values({ invoiceNo: `${cfg.invoicePrefix}${nextNumber(tx, "nextInvoiceNo")}`, ...row })
      .returning()
      .get();
  }
  out.forEach((o, i) => {
    tx.insert(t.saleLines)
      .values({
        saleId: sale.id,
        productId: o.productId,
        batchId: o.batch.id,
        qty: o.qty,
        unitPrice: o.unitPrice,
        unitCost: o.batch.cost,
        lineDiscount: totals.lineDiscounts[i]!,
        lineTax: totals.lineTaxes[i]!,
      })
      .run();
  });
  setDocStock(tx, "sales", sale.id, saleMoves(out.map((o) => ({ batchId: o.batch.id, qty: o.qty }))), old ? "Bill changed" : null);
  if (v.orderId) markBilled(tx, v.orderId, sale.id);
  return sale;
}

/** Deletes a bill: its items go back to stock and nobody owes it. It can be put back. */
export function deleteSale(tx: Tx, id: string) {
  const s = liveSale(tx, id);
  assertNoReturns(tx, id, "delete");
  setDocStock(tx, "sales", id, [], "Bill deleted");
  tx.update(t.sales).set({ deletedAt: nowIso() }).where(eq(t.sales.id, id)).run();
  audit(tx, { action: "sale.delete", entity: "sale", entityId: id, before: { invoiceNo: s.invoiceNo, total: s.total } });
  return { id, message: `Bill ${s.invoiceNo} deleted` };
}

export function restoreSale(tx: Tx, id: string) {
  const s = tx.select().from(t.sales).where(eq(t.sales.id, id)).get();
  if (!s?.deletedAt) throw new UserError("This bill is not deleted");
  setDocStock(tx, "sales", id, saleMoves(tx.select().from(t.saleLines).where(eq(t.saleLines.saleId, id)).all()), "Bill put back");
  tx.update(t.sales).set({ deletedAt: null }).where(eq(t.sales.id, id)).run();
  audit(tx, { action: "sale.restore", entity: "sale", entityId: id, after: { invoiceNo: s.invoiceNo, total: s.total } });
  return { id, message: `Bill ${s.invoiceNo} put back` };
}

/** What New sale needs to edit a bill: its details, and the units it already holds. */
export function saleForEdit(db: DbOrTx, id: string): SaleEdit {
  const s = liveSale(db, id);
  if (db.select({ id: t.returns.id }).from(t.returns).where(and(eq(t.returns.saleId, id), isNull(t.returns.deletedAt))).get())
    throw new UserError("Items from this bill were returned. Delete the return first, then edit the bill.");
  const lines = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, id)).orderBy(sql`"sale_lines"."rowid"`).all();
  const cfg = db.select({ bp: t.settings.salesTaxRateBp }).from(t.settings).get()!;
  const customer = db.select().from(t.customers).where(eq(t.customers.id, s.customerId)).get()!;
  const productIds = [...new Set(lines.map((l) => l.productId))];
  return {
    id,
    invoiceNo: s.invoiceNo,
    date: s.date,
    customerId: s.customerId,
    customer: { id: customer.id, name: customer.name, type: customerKind(customer), location: customer.location, isWalkIn: customer.isWalkIn },
    discount: s.discount,
    method: s.paymentMethod,
    advance: s.paymentMethod === "credit" ? s.paidAtSale : 0,
    note: s.note,
    taxBp: taxRateOf(s, cfg.bp),
    lines: lines.map((l) => ({ productId: l.productId, batchId: l.batchId, qty: l.qty, unitPrice: l.unitPrice })),
    // The screen's own lists leave out deleted products and empty batches; this bill still needs them.
    products: posProducts(db, inArray(t.products.id, productIds)),
    batches: db.select().from(t.batches).where(inArray(t.batches.id, lines.map((l) => l.batchId))).all(),
  };
}

const returnedQty = sql<number>`coalesce((select sum(rl.qty) from return_lines rl join returns r on r.id = rl.return_id where rl.sale_line_id = "sale_lines"."id" and r.deleted_at is null), 0)`;

/** Everything the bill view needs. */
export function saleDetail(db: DbOrTx, id: string): BillDetail | null {
  const row = db.select({ sale: t.sales, customer: t.customers }).from(t.sales).innerJoin(t.customers, eq(t.customers.id, t.sales.customerId)).where(and(eq(t.sales.id, id), isNull(t.sales.deletedAt))).get();
  if (!row) return null;
  const lines = db
    .select({
      id: t.saleLines.id,
      productId: t.saleLines.productId,
      batchId: t.saleLines.batchId,
      qty: t.saleLines.qty,
      unitPrice: t.saleLines.unitPrice,
      lineDiscount: t.saleLines.lineDiscount,
      lineTax: t.saleLines.lineTax,
      name: t.products.name,
      unit: t.products.unit,
      sku: t.products.sku,
      batchNo: t.batches.batchNo,
      expiryDate: t.batches.expiryDate,
      returned: returnedQty,
    })
    .from(t.saleLines)
    .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
    .innerJoin(t.batches, eq(t.batches.id, t.saleLines.batchId))
    .where(eq(t.saleLines.saleId, id))
    .orderBy(sql`"sale_lines"."rowid"`)
    .all();
  const rets = db
    .select({
      id: t.returns.id,
      date: t.returns.date,
      total: t.returns.total,
      cashRefund: t.returns.cashRefund,
      refundMethod: t.returns.refundMethod,
      note: t.returns.note,
      damaged: sql<number>`(select coalesce(sum(rl.qty), 0) from return_lines rl where rl.return_id = "returns"."id" and rl.damaged = 1)`,
    })
    .from(t.returns)
    .where(and(eq(t.returns.saleId, id), isNull(t.returns.deletedAt)))
    .orderBy(asc(t.returns.createdAt))
    .all();
  const s = row.sale;
  const c = row.customer;
  // Damaged items stay paid for; good ones went back on the shelf, so their cost comes back.
  const back = db
    .select({ net: sql<number>`coalesce(sum(${t.returnLines.refundNet}), 0)`, cost: sql<number>`coalesce(sum(case when ${t.returnLines.damaged} then 0 else ${t.returnLines.qty} * ${t.saleLines.unitCost} end), 0)` })
    .from(t.returnLines)
    .innerJoin(t.returns, eq(t.returns.id, t.returnLines.returnId))
    .innerJoin(t.saleLines, eq(t.saleLines.id, t.returnLines.saleLineId))
    .where(and(eq(t.saleLines.saleId, id), isNull(t.returns.deletedAt)))
    .get()!;
  const paidFor = db.select({ n: sql<number>`coalesce(sum(${t.saleLines.qty} * ${t.saleLines.unitCost}), 0)` }).from(t.saleLines).where(eq(t.saleLines.saleId, id)).get()!.n - back.cost;
  return {
    cost: paidFor,
    profit: s.total - s.tax - back.net - paidFor,
    id: s.id,
    invoiceNo: s.invoiceNo,
    date: s.date,
    createdAt: s.createdAt,
    subtotal: s.subtotal,
    discount: s.discount,
    tax: s.tax,
    total: s.total,
    paidAtSale: s.paidAtSale,
    paymentMethod: s.paymentMethod,
    note: s.note,
    customer: { id: c.id, name: c.name, type: customerKind(c), location: c.location, phone: c.phone, whatsapp: c.whatsapp, isWalkIn: c.isWalkIn },
    lines,
    returns: rets,
    returnedTotal: rets.reduce((a, r) => a + r.total, 0),
    balance: c.isWalkIn ? null : customerBalance(db, c.id),
  };
}

/**
 * Takes items back from a customer. Stock goes back to the SAME batch; the customer's balance
 * goes down, or a walk-in customer gets money back (recorded as the cash refund) (§6.4).
 */
export function createReturn(tx: Tx, v: ReturnInput, today: IsoDay) {
  const r = writeReturn(tx, v, today, null);
  const shelf = r.damaged ? ` ${r.damaged} damaged written off.` : "";
  return {
    id: r.id,
    total: r.total,
    cash: r.cash,
    message: (r.cash ? `Returned. Give back ${formatRs(r.cash)}.` : `Returned. ${formatRs(r.total)} taken off ${r.customer}'s balance.`) + shelf,
  };
}

type ReturnRow_ = typeof t.returns.$inferSelect;

function liveReturn(tx: Tx, id: string): ReturnRow_ {
  const r = tx.select().from(t.returns).where(eq(t.returns.id, id)).get();
  if (!r || r.deletedAt) throw new UserError("This return was deleted. You can put it back from Deleted items.");
  return r;
}

export function updateReturn(tx: Tx, id: string, v: Omit<ReturnInput, "saleId">, today: IsoDay) {
  const cur = liveReturn(tx, id);
  const lines = tx.select().from(t.returnLines).where(eq(t.returnLines.returnId, id)).all();
  writeReturn(tx, { ...v, saleId: cur.saleId }, today, cur);
  audit(tx, { action: "return.update", entity: "return", entityId: id, before: { ...cur, lines }, after: v });
  return { id, message: "Return changed" };
}

export function deleteReturn(tx: Tx, id: string) {
  const cur = liveReturn(tx, id);
  setDocStock(tx, "returns", id, [], "Return deleted");
  tx.update(t.returns).set({ deletedAt: nowIso() }).where(eq(t.returns.id, id)).run();
  audit(tx, { action: "return.delete", entity: "return", entityId: id, before: { saleId: cur.saleId, total: cur.total } });
  return { id, message: "Return deleted" };
}

export function restoreReturn(tx: Tx, id: string) {
  const cur = tx.select().from(t.returns).where(eq(t.returns.id, id)).get();
  if (!cur?.deletedAt) throw new UserError("This return is not deleted");
  const sale = tx.select().from(t.sales).where(eq(t.sales.id, cur.saleId)).get();
  if (!sale || sale.deletedAt) throw new UserError(`Bill ${sale?.invoiceNo ?? ""} is deleted too. Put the bill back first.`);
  const lines = tx
    .select({ r: t.returnLines, batchId: t.saleLines.batchId, sold: t.saleLines.qty, returned: returnedQty, name: t.products.name })
    .from(t.returnLines)
    .innerJoin(t.saleLines, eq(t.saleLines.id, t.returnLines.saleLineId))
    .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
    .where(eq(t.returnLines.returnId, id))
    .all();
  for (const l of lines) if (l.returned + l.r.qty > l.sold) throw new UserError(`${l.name} was already returned in another return`);
  setDocStock(tx, "returns", id, returnMoves(lines.map((l) => ({ batchId: l.batchId, qty: l.r.qty, damaged: l.r.damaged }))), "Return put back");
  tx.update(t.returns).set({ deletedAt: null }).where(eq(t.returns.id, id)).run();
  audit(tx, { action: "return.restore", entity: "return", entityId: id, after: { total: cur.total } });
  return { id, message: "Return put back" };
}

/** Everything comes back in; damaged units go straight out again as written off (the ledger shows both). */
const returnMoves = (lines: { batchId: string; qty: number; damaged: boolean }[]): WantedMove[] =>
  lines.flatMap((l) => [
    { batchId: l.batchId, reason: "return" as const, qty: l.qty },
    ...(l.damaged ? [{ batchId: l.batchId, reason: "write_off" as const, qty: -l.qty }] : []),
  ]);

function writeReturn(tx: Tx, v: ReturnInput, today: IsoDay, old: ReturnRow_ | null) {
  const date = v.date ?? old?.date ?? today;
  if (date > today) throw new UserError("The date can't be in the future", "date");
  const sale = tx.select().from(t.sales).where(and(eq(t.sales.id, v.saleId), isNull(t.sales.deletedAt))).get();
  if (!sale) throw new UserError("Bill not found");
  const customer = tx.select().from(t.customers).where(eq(t.customers.id, sale.customerId)).get()!;
  const wanted = v.lines.filter((l) => l.qty > 0);
  if (!wanted.length) throw new UserError("Enter how many of an item came back");
  // Editing: take this return's own lines away first, so they don't count as already returned.
  if (old) tx.delete(t.returnLines).where(eq(t.returnLines.returnId, old.id)).run();

  const lines = tx
    .select({ line: t.saleLines, name: t.products.name, returned: returnedQty })
    .from(t.saleLines)
    .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
    .where(eq(t.saleLines.saleId, v.saleId))
    .all();
  const byId = new Map(lines.map((l) => [l.line.id, l]));

  const rows: { saleLineId: string; batchId: string; qty: number; refundAmount: Paisa; refundNet: Paisa; damaged: boolean }[] = [];
  for (const w of wanted) {
    const l = byId.get(w.saleLineId);
    if (!l) throw new UserError("That item is not on this bill");
    if (rows.some((r) => r.saleLineId === w.saleLineId)) throw new UserError("The same item is listed twice");
    const left = l.line.qty - l.returned;
    if (w.qty > left) throw new UserError(left ? `${l.name}: only ${left} can still be returned` : `${l.name} was already returned in full`, `qty.${w.saleLineId}`);
    const gross = l.line.qty * l.line.unitPrice - l.line.lineDiscount;
    rows.push({
      saleLineId: l.line.id,
      batchId: l.line.batchId,
      qty: w.qty,
      refundAmount: refundShare(gross + l.line.lineTax, l.line.qty, l.returned, w.qty),
      refundNet: refundShare(gross, l.line.qty, l.returned, w.qty),
      damaged: w.damaged,
    });
  }
  const total = rows.reduce((s, r) => s + r.refundAmount, 0);
  const cash = customer.isWalkIn ? total : 0;
  const row = { saleId: sale.id, customerId: sale.customerId, date, total, cashRefund: cash, refundMethod: cash ? v.refundMethod : null, note: v.note };
  const ret = old ? tx.update(t.returns).set(row).where(eq(t.returns.id, old.id)).returning().get()! : tx.insert(t.returns).values(row).returning().get();
  for (const r of rows) tx.insert(t.returnLines).values({ returnId: ret.id, saleLineId: r.saleLineId, qty: r.qty, refundAmount: r.refundAmount, refundNet: r.refundNet, damaged: r.damaged }).run();
  setDocStock(tx, "returns", ret.id, returnMoves(rows), rows.some((r) => r.damaged) ? "Damaged, returned by the customer" : null);
  return { id: ret.id, total, cash, customer: customer.name, damaged: rows.filter((r) => r.damaged).reduce((s, r) => s + r.qty, 0) };
}

const billCols = {
  id: t.sales.id,
  invoiceNo: t.sales.invoiceNo,
  date: t.sales.date,
  total: t.sales.total,
  method: t.sales.paymentMethod,
  customer: t.customers.name,
  items: sql<number>`(select count(distinct sl.product_id) from sale_lines sl where sl.sale_id = "sales"."id")`,
  returned: sql<number>`(select coalesce(sum(rl.qty), 0) from return_lines rl join returns r on r.id = rl.return_id where r.sale_id = "sales"."id" and r.deleted_at is null)`,
};
const newestFirst = [desc(t.sales.createdAt), desc(sql`"sales"."rowid"`)];

/** Latest bills, for Home. */
export function latestSales(db: DbOrTx, limit = 8): LatestBill[] {
  return db.select(billCols).from(t.sales).innerJoin(t.customers, eq(t.customers.id, t.sales.customerId)).where(isNull(t.sales.deletedAt)).orderBy(...newestFirst).limit(limit).all();
}

export const BILLS_PER_PAGE = 50;

/** The Bills page: newest first, searchable by bill number, customer or an item on the bill. */
export function listBills(db: DbOrTx, v: BillsQuery, today: IsoDay): BillsPage {
  const like = `%${v.q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const where = and(
    isNull(t.sales.deletedAt),
    v.filter === "today" ? eq(t.sales.date, today) : v.filter === "week" ? gt(t.sales.date, addDays(today, -7)) : v.filter === "all" ? undefined : eq(t.sales.paymentMethod, v.filter),
    v.q.trim()
      ? sql`(${t.sales.invoiceNo} like ${like} escape '\\' or ${t.customers.name} like ${like} escape '\\' or exists (
        select 1 from sale_lines sl join products p on p.id = sl.product_id
        where sl.sale_id = "sales"."id" and (p.name like ${like} escape '\\' or p.sku like ${like} escape '\\')))`
      : undefined,
  );
  const sum = db.select({ n: sql<number>`count(*)`, total: sql<number>`coalesce(sum(${t.sales.total}), 0)` }).from(t.sales).innerJoin(t.customers, eq(t.customers.id, t.sales.customerId)).where(where).get()!;
  const pages = Math.max(1, Math.ceil(sum.n / BILLS_PER_PAGE));
  const page = Math.min(v.page, pages - 1);
  const rows = db.select(billCols).from(t.sales).innerJoin(t.customers, eq(t.customers.id, t.sales.customerId)).where(where).orderBy(...newestFirst).limit(BILLS_PER_PAGE).offset(page * BILLS_PER_PAGE).all();
  return { rows, count: sum.n, total: sum.total, page, pages };
}

/** Customer returns, newest first, searchable by bill number or customer. */
export function listReturns(db: DbOrTx, q = "", limit = 300): ReturnRow[] {
  const like = `%${q.trim().replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const rows = db
    .select({
      id: t.returns.id,
      saleId: t.returns.saleId,
      date: t.returns.date,
      total: t.returns.total,
      cashRefund: t.returns.cashRefund,
      refundMethod: t.returns.refundMethod,
      note: t.returns.note,
      invoiceNo: t.sales.invoiceNo,
      customer: t.customers.name,
    })
    .from(t.returns)
    .innerJoin(t.sales, eq(t.sales.id, t.returns.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.returns.customerId))
    .where(and(isNull(t.returns.deletedAt), q.trim() ? sql`(${t.sales.invoiceNo} like ${like} escape '\\' or ${t.customers.name} like ${like} escape '\\')` : undefined))
    .orderBy(desc(t.returns.date), desc(t.returns.createdAt), desc(sql`"returns"."rowid"`))
    .limit(limit)
    .all();
  const lines = rows.length
    ? db
        .select({ returnId: t.returnLines.returnId, saleLineId: t.returnLines.saleLineId, qty: t.returnLines.qty, damaged: t.returnLines.damaged, name: t.products.name })
        .from(t.returnLines)
        .innerJoin(t.saleLines, eq(t.saleLines.id, t.returnLines.saleLineId))
        .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
        .where(inArray(t.returnLines.returnId, rows.map((r) => r.id)))
        .all()
    : [];
  return rows.map((r) => {
    const mine = lines.filter((l) => l.returnId === r.id);
    return { ...r, lines: mine, units: mine.reduce((n, l) => n + l.qty, 0), damaged: mine.filter((l) => l.damaged).reduce((n, l) => n + l.qty, 0) };
  });
}
