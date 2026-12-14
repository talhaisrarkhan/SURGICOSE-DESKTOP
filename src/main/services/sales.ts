/**
 * Sales and customer returns. Each runs in ONE synchronous SQLite transaction (rule 2), which
 * also serialises bills: two quick sales can never both take the last unit (rule 3). Every
 * unit leaves or comes back through moveStock (rule 5), and the invoice number is taken
 * inside the transaction, so numbers are sequential with no gaps.
 */
import { and, asc, desc, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import type { BillDetail, LatestBill, PosData, ReturnableBill, ReturnRow } from "@shared/api";
import type { IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { formatRs, type Paisa } from "@shared/money";
import { billTotals, pickBatches, refundShare } from "@shared/sale";
import type { ReturnInput, SaleInput } from "@shared/schemas";
import type { BatchLite } from "@shared/stock";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { markBilled } from "./catalog";
import { activeCustomers, customerBalance } from "./customers";
import { nextNumber } from "./purchases";
import { moveStock } from "./stock-moves";

/** What the New sale screen needs, in one read. */
export function posData(db: DbOrTx, today: IsoDay): PosData {
  const products = db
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
    .where(isNull(t.products.deletedAt))
    .orderBy(sql`lower(${t.products.name})`)
    .all();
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
    products: products.map((p) => ({ ...p, hasPhoto: !!p.hasPhoto })),
    batches,
    categories,
    customers: activeCustomers(db),
    taxBp: s.taxOn ? s.taxBp : null,
    printOnSave: s.printOnSave,
  };
}

export function createSale(tx: Tx, v: SaleInput, today: IsoDay) {
  if (!v.lines.length) throw new UserError("The bill is empty");
  const customer = tx
    .select()
    .from(t.customers)
    .where(and(eq(t.customers.id, v.customerId), isNull(t.customers.deletedAt)))
    .get();
  if (!customer) throw new UserError("Choose a customer", "customerId");
  if (v.method === "credit" && customer.isWalkIn) throw new UserError("The walk-in customer can't buy on credit. Choose or add the customer.", "method");
  if (v.method !== "credit" && v.advance) throw new UserError("An advance is only for credit bills", "advance");

  const ids = [...new Set(v.lines.map((l) => l.productId))];
  const products = tx
    .select()
    .from(t.products)
    .where(and(inArray(t.products.id, ids), isNull(t.products.deletedAt)))
    .all();
  if (products.length !== ids.length) throw new UserError("An item on the bill no longer exists. Remove it and try again.");
  const product = new Map(products.map((p) => [p.id, p]));

  const candidates: BatchLite[] = tx
    .select()
    .from(t.batches)
    .where(and(inArray(t.batches.productId, ids), eq(t.batches.status, "ok"), gt(t.batches.qtyOnHand, 0)))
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
    const r = pickBatches(byProduct.get(l.productId) ?? [], l.qty, today, { pinnedBatchId: l.batchId, taken });
    if (r.short > 0) {
      const have = l.qty - r.short;
      if (l.batchId) throw new UserError(`${p.name}: only ${have} ${p.unit} left in the chosen batch`);
      throw new UserError(have ? `${p.name}: only ${have} ${p.unit} can be sold (the rest is expired, stopped or sold)` : `${p.name} is out of stock`);
    }
    for (const pk of r.picks) out.push({ cart: i, productId: l.productId, batch: pk.batch, qty: pk.qty, unitPrice: l.unitPrice });
  }
  out.sort((a, b) => a.cart - b.cart); // keep the bill in the order it was rung up

  const cfg = tx.select().from(t.settings).get()!;
  const amounts = out.map((o) => o.qty * o.unitPrice);
  const subtotal = amounts.reduce((a, b) => a + b, 0);
  if (v.discount > subtotal) throw new UserError("The discount is more than the bill", "discount");
  const totals = billTotals(amounts, v.discount, cfg.salesTaxEnabled ? cfg.salesTaxRateBp : null);
  if (v.method === "credit" && v.advance > totals.total) throw new UserError("The advance is more than the bill total", "advance");
  const paid = v.method === "credit" ? v.advance : totals.total;

  const invoiceNo = `${cfg.invoicePrefix}${nextNumber(tx, "nextInvoiceNo")}`;
  const sale = tx
    .insert(t.sales)
    .values({
      invoiceNo,
      date: today,
      customerId: customer.id,
      subtotal: totals.subtotal,
      discount: totals.discount,
      tax: totals.tax,
      total: totals.total,
      paidAtSale: paid,
      paymentMethod: v.method,
      note: v.note,
    })
    .returning()
    .get();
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
    moveStock(tx, { batchId: o.batch.id, qty: -o.qty, reason: "sale", refTable: "sales", refId: sale.id });
  });
  if (v.orderId) markBilled(tx, v.orderId, sale.id);
  return { id: sale.id, invoiceNo, total: sale.total, message: `${invoiceNo} saved, ${formatRs(sale.total)}` };
}

const returnedQty = sql<number>`coalesce((select sum(rl.qty) from return_lines rl where rl.sale_line_id = "sale_lines"."id"), 0)`;

/** Everything the bill view needs. */
export function saleDetail(db: DbOrTx, id: string): BillDetail | null {
  const row = db.select({ sale: t.sales, customer: t.customers }).from(t.sales).innerJoin(t.customers, eq(t.customers.id, t.sales.customerId)).where(eq(t.sales.id, id)).get();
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
    .where(eq(t.returns.saleId, id))
    .orderBy(asc(t.returns.createdAt))
    .all();
  const s = row.sale;
  const c = row.customer;
  return {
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
    customer: { id: c.id, name: c.name, type: c.type, location: c.location, phone: c.phone, whatsapp: c.whatsapp, isWalkIn: c.isWalkIn },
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
  const sale = tx.select().from(t.sales).where(eq(t.sales.id, v.saleId)).get();
  if (!sale) throw new UserError("Bill not found");
  const customer = tx.select().from(t.customers).where(eq(t.customers.id, sale.customerId)).get()!;
  const wanted = v.lines.filter((l) => l.qty > 0);
  if (!wanted.length) throw new UserError("Enter how many of an item came back");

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
  const ret = tx
    .insert(t.returns)
    .values({ saleId: sale.id, customerId: sale.customerId, date: today, total, cashRefund: cash, refundMethod: cash ? v.refundMethod : null, note: v.note })
    .returning()
    .get();
  for (const r of rows) {
    tx.insert(t.returnLines).values({ returnId: ret.id, saleLineId: r.saleLineId, qty: r.qty, refundAmount: r.refundAmount, refundNet: r.refundNet, damaged: r.damaged }).run();
    moveStock(tx, { batchId: r.batchId, qty: r.qty, reason: "return", refTable: "returns", refId: ret.id });
    // Damaged: it came back (the ledger shows that), and goes straight out as written off.
    if (r.damaged) moveStock(tx, { batchId: r.batchId, qty: -r.qty, reason: "write_off", refTable: "returns", refId: ret.id, note: "Damaged, returned by the customer" });
  }
  // A written-off batch holds no stock; units returned in good condition make it a live batch
  // again. Stopped batches stay stopped (a recall must not be undone by a return).
  const batchIds = [...new Set(rows.filter((r) => !r.damaged).map((r) => r.batchId))];
  if (batchIds.length)
    tx.update(t.batches)
      .set({ status: "ok" })
      .where(and(inArray(t.batches.id, batchIds), eq(t.batches.status, "written_off")))
      .run();
  const damaged = rows.filter((r) => r.damaged).reduce((s, r) => s + r.qty, 0);
  const shelf = damaged ? ` ${damaged} damaged written off.` : "";
  return {
    id: ret.id,
    total,
    cash,
    message: (cash ? `Returned. Give back ${formatRs(cash)}.` : `Returned. ${formatRs(total)} taken off ${customer.name}'s balance.`) + shelf,
  };
}

/** Latest bills, for the dashboard and lists. */
export function latestSales(db: DbOrTx, limit = 8): LatestBill[] {
  return db
    .select({ id: t.sales.id, invoiceNo: t.sales.invoiceNo, date: t.sales.date, total: t.sales.total, method: t.sales.paymentMethod, customer: t.customers.name })
    .from(t.sales)
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .orderBy(desc(t.sales.createdAt), desc(sql`"sales"."rowid"`))
    .limit(limit)
    .all();
}

/**
 * Bills to take a return against (the Returns page): newest first, searchable by bill number,
 * customer name or an item on the bill. `sold`/`returned` are units, so the list can show
 * what can still come back.
 */
export function findBills(db: DbOrTx, q: string, limit = 40): ReturnableBill[] {
  const term = q.trim();
  const like = `%${term.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const match = term
    ? sql`(${t.sales.invoiceNo} like ${like} escape '\\' or ${t.customers.name} like ${like} escape '\\' or exists (
        select 1 from sale_lines sl join products p on p.id = sl.product_id
        where sl.sale_id = "sales"."id" and (p.name like ${like} escape '\\' or p.sku like ${like} escape '\\')))`
    : sql`1`;
  return db
    .select({
      id: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      total: t.sales.total,
      method: t.sales.paymentMethod,
      customer: t.customers.name,
      walkIn: t.customers.isWalkIn,
      sold: sql<number>`(select coalesce(sum(sl.qty), 0) from sale_lines sl where sl.sale_id = "sales"."id")`,
      returned: sql<number>`(select coalesce(sum(rl.qty), 0) from return_lines rl join sale_lines sl on sl.id = rl.sale_line_id where sl.sale_id = "sales"."id")`,
    })
    .from(t.sales)
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .where(match)
    .orderBy(desc(t.sales.createdAt), desc(sql`"sales"."rowid"`))
    .limit(limit)
    .all();
}

/** Latest customer returns, newest first. */
export function latestReturns(db: DbOrTx, limit = 15): ReturnRow[] {
  return db
    .select({
      id: t.returns.id,
      saleId: t.returns.saleId,
      date: t.returns.date,
      total: t.returns.total,
      cashRefund: t.returns.cashRefund,
      invoiceNo: t.sales.invoiceNo,
      customer: t.customers.name,
      units: sql<number>`(select coalesce(sum(rl.qty), 0) from return_lines rl where rl.return_id = "returns"."id")`,
      damaged: sql<number>`(select coalesce(sum(rl.qty), 0) from return_lines rl where rl.return_id = "returns"."id" and rl.damaged = 1)`,
    })
    .from(t.returns)
    .innerJoin(t.sales, eq(t.sales.id, t.returns.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.returns.customerId))
    .orderBy(desc(t.returns.createdAt), desc(sql`"returns"."rowid"`))
    .limit(limit)
    .all();
}
