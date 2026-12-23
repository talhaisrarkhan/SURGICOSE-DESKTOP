/**
 * Loads the rows the report maths in shared/report.ts needs, for one period (brief §6.10),
 * and the dashboard (§6.1).
 */
import { and, asc, between, eq, isNull, sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import * as t from "../db/schema";
import type { DashboardData, WorkItem } from "@shared/api";
import { addDays, formatDate, type IsoDay } from "@shared/dates";
import { formatRs } from "@shared/money";
import {
  billRows,
  breakdowns,
  customerRows,
  dailySeries,
  itemRows,
  moneyRows,
  periodOf,
  periodText,
  summarize,
  whatToDo,
  type PeriodKind,
  type Report,
  type ReportInput,
  type ReturnedLine,
  type SoldLine,
} from "@shared/report";
import { waitingCount } from "./catalog";
import { customerList } from "./customers";
import { getSettings } from "./settings";
import { latestSales } from "./sales";
import { highDemand, loadInventory } from "./stock-queries";
import { supplierBalances } from "./suppliers";

const category = sql<string>`coalesce(${t.categories.name}, 'Other')`;

const customerType_ = sql<"hospital" | "pharmacy" | "person" | "walkin">`case when ${t.customers.isPerson} then 'person' else ${t.customers.type} end`;

export function loadReportInput(db: DbOrTx, from: IsoDay, to: IsoDay): ReportInput {
  const lines: SoldLine[] = db
    .select({
      saleId: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      customerId: t.customers.id,
      customer: t.customers.name,
      customerType: customerType_,
      location: t.customers.location,
      method: t.sales.paymentMethod,
      productId: t.products.id,
      product: t.products.name,
      unit: t.products.unit,
      category,
      qty: t.saleLines.qty,
      unitPrice: t.saleLines.unitPrice,
      unitCost: t.saleLines.unitCost,
      lineDiscount: t.saleLines.lineDiscount,
      lineTax: t.saleLines.lineTax,
    })
    .from(t.saleLines)
    .innerJoin(t.sales, eq(t.sales.id, t.saleLines.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
    .leftJoin(t.categories, eq(t.categories.id, t.products.categoryId))
    .where(and(between(t.sales.date, from, to), isNull(t.sales.deletedAt)))
    .orderBy(asc(t.sales.date), asc(t.sales.createdAt), sql`${t.saleLines}.rowid`)
    .all();

  const returns: ReturnedLine[] = db
    .select({
      returnDate: t.returns.date,
      saleId: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      customerId: t.customers.id,
      customer: t.customers.name,
      customerType: customerType_,
      location: t.customers.location,
      method: t.sales.paymentMethod,
      productId: t.products.id,
      product: t.products.name,
      unit: t.products.unit,
      category,
      qty: t.returnLines.qty,
      // A damaged item is lost: its cost is not taken back off "Bought for", so the whole
      // refund comes off profit.
      unitCost: sql<number>`case when ${t.returnLines.damaged} then 0 else ${t.saleLines.unitCost} end`,
      refundNet: t.returnLines.refundNet,
      damaged: t.returnLines.damaged,
    })
    .from(t.returnLines)
    .innerJoin(t.returns, eq(t.returns.id, t.returnLines.returnId))
    .innerJoin(t.saleLines, eq(t.saleLines.id, t.returnLines.saleLineId))
    .innerJoin(t.sales, eq(t.sales.id, t.saleLines.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .innerJoin(t.products, eq(t.products.id, t.saleLines.productId))
    .leftJoin(t.categories, eq(t.categories.id, t.products.categoryId))
    .where(and(between(t.returns.date, from, to), isNull(t.returns.deletedAt)))
    .all();

  const sales = db
    .select({
      saleId: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      customer: t.customers.name,
      total: t.sales.total,
      paidAtSale: t.sales.paidAtSale,
      method: t.sales.paymentMethod,
    })
    .from(t.sales)
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .where(and(between(t.sales.date, from, to), isNull(t.sales.deletedAt)))
    .orderBy(asc(t.sales.date), asc(t.sales.createdAt))
    .all();

  const expenses = db
    .select({ date: t.expenses.date, title: t.expenses.title, amount: t.expenses.amount, method: t.expenses.method })
    .from(t.expenses)
    .where(and(between(t.expenses.date, from, to), isNull(t.expenses.deletedAt)))
    .orderBy(asc(t.expenses.date))
    .all();

  const paymentsIn = db
    .select({ date: t.payments.date, customer: t.customers.name, amount: t.payments.amount, taxDeducted: t.payments.taxDeducted, method: t.payments.method, note: t.payments.note })
    .from(t.payments)
    .innerJoin(t.customers, eq(t.customers.id, t.payments.customerId))
    .where(and(eq(t.payments.direction, "in"), between(t.payments.date, from, to), isNull(t.payments.deletedAt)))
    .all();

  const paymentsOut = db
    .select({ date: t.payments.date, supplier: t.suppliers.name, amount: t.payments.amount, method: t.payments.method, note: t.payments.note })
    .from(t.payments)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.payments.supplierId))
    .where(and(eq(t.payments.direction, "out"), between(t.payments.date, from, to), isNull(t.payments.deletedAt)))
    .all();

  const refunds = db
    .select({ date: t.returns.date, customer: t.customers.name, invoiceNo: t.sales.invoiceNo, amount: t.returns.cashRefund, method: sql<string>`coalesce(${t.returns.refundMethod}, 'cash')` })
    .from(t.returns)
    .innerJoin(t.sales, eq(t.sales.id, t.returns.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.returns.customerId))
    .where(and(between(t.returns.date, from, to), sql`${t.returns.cashRefund} > 0`, isNull(t.returns.deletedAt)))
    .all();

  const supplierRefunds = db
    .select({ date: t.supplierRefunds.date, supplier: t.suppliers.name, amount: t.supplierRefunds.amount, method: t.supplierRefunds.method, note: t.supplierRefunds.note })
    .from(t.supplierRefunds)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierRefunds.supplierId))
    .where(and(between(t.supplierRefunds.date, from, to), isNull(t.supplierRefunds.deletedAt)))
    .all();

  // Taken off the shelf by hand. Damaged customer returns are not here: they are already in the refund.
  const lost = db.all<ReportInput["lost"][number]>(sql`
    select x.* from (
      select coalesce(m.day, date(m.created_at, '+5 hours')) as date, p.name as product, -m.qty as qty, b.cost as cost, coalesce(m.note, '') as why
      from stock_moves m join batches b on b.id = m.batch_id join products p on p.id = b.product_id
      where m.qty < 0 and m.reason in ('write_off', 'adjustment') and m.ref_table in ('batches', 'products') and m.undone_at is null
    ) x where x.date between ${from} and ${to} order by x.date`);

  return { lines, returns, sales, expenses, paymentsIn, paymentsOut, refunds, supplierRefunds, lost };
}

/** Cash and bank: opening cash + all money in − all money out, up to the end of `to`. */
export function cashPosition(db: DbOrTx, to: IsoDay): number {
  const r = db.get<{ cash: number }>(sql`
    select
      coalesce((select sum(paid_at_sale) from sales where deleted_at is null and date <= ${to}), 0)
      + coalesce((select sum(amount) from payments where direction = 'in' and deleted_at is null and date <= ${to}), 0)
      + coalesce((select sum(amount) from supplier_refunds where deleted_at is null and date <= ${to}), 0)
      - coalesce((select sum(amount) from payments where direction = 'out' and deleted_at is null and date <= ${to}), 0)
      - coalesce((select sum(cash_refund) from returns where deleted_at is null and date <= ${to}), 0)
      - coalesce((select sum(amount) from expenses where deleted_at is null and date <= ${to}), 0)
      as cash`);
  return getSettings(db).openingCash + (r?.cash ?? 0);
}

/** Per customer in the period: sold on credit, and what cleared it (payments, tax deducted, returned items). */
function creditMoves(db: DbOrTx, from: IsoDay, to: IsoDay) {
  const rows = db.all<{ id: string; given: number; back: number }>(sql`
    select id, sum(given) as given, sum(back) as back from (
      select customer_id as id, total - paid_at_sale as given, 0 as back from sales where deleted_at is null and payment_method = 'credit' and date between ${from} and ${to}
      union all select customer_id, 0, amount + tax_deducted from payments where deleted_at is null and direction = 'in' and date between ${from} and ${to}
      union all select customer_id, 0, total - cash_refund from returns where deleted_at is null and date between ${from} and ${to}
    ) x group by id`);
  return new Map(rows.map((r) => [r.id, r]));
}

/** Everything the Reports page, the WhatsApp text and the Excel file show. */
export function buildReport(db: DbOrTx, kind: PeriodKind, end: IsoDay, today: IsoDay, start?: IsoDay): Report {
  const { now, prev } = periodOf(kind, end, today, start);
  const settings = getSettings(db);
  const input = loadReportInput(db, now.from, now.to);
  const prevInput = loadReportInput(db, prev.from, prev.to);
  const s = summarize(input);
  const ps = summarize(prevInput);
  const items = itemRows(input);
  const customers = customerRows(input);
  const credit = customerList(db, today).filter((c) => !c.isWalkIn);
  const owes = new Map(credit.map((c) => [c.id, c]));
  const creditToCollect = credit.reduce((x, c) => x + Math.max(0, c.balance), 0);
  const late = [...credit].sort((a, b) => b.pastDue - a.pastDue)[0];

  const inv = loadInventory(db, today);
  const hot = new Set(highDemand(db, today).map((h) => h.productId));
  const hotLow = inv.rows.filter((r) => hot.has(r.id) && r.low).map((r) => r.name);

  // Daily shows the two weeks up to that day, so a bar can be clicked to move between days.
  const seriesFrom = kind === "daily" ? addDays(now.to, -13) : now.from;
  const series = dailySeries(kind === "daily" ? loadReportInput(db, seriesFrom, now.to) : input, seriesFrom, now.to);

  const prevText = now.days === 1 ? "the day before" : `the ${now.days} days before`;
  const moved = creditMoves(db, now.from, now.to);
  return {
    business: settings.businessName,
    asOf: today,
    period: now,
    prev,
    periodText: periodText(now),
    prevText,
    summary: s,
    prevSummary: ps,
    items,
    customers: customers.map((c) => ({ ...c, owesNow: owes.get(c.customerId)?.balance ?? 0 })),
    bills: billRows(input),
    breakdowns: breakdowns(input),
    series,
    money: moneyRows(input),
    lines: input.lines,
    returns: input.returns,
    credit: [...credit].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name)).map((c) => ({ id: c.id, name: c.name, type: c.type, location: c.location, balance: c.balance, pastDue: c.pastDue, ageing: c.ageing, given: moved.get(c.id)?.given ?? 0, back: moved.get(c.id)?.back ?? 0 })),
    creditGiven: [...moved.values()].reduce((x, m) => x + m.given, 0),
    creditBack: [...moved.values()].reduce((x, m) => x + m.back, 0),
    creditToCollect,
    openingCash: settings.openingCash,
    cashNow: cashPosition(db, now.to),
    advice: whatToDo({
      now: s,
      prev: ps,
      prevText,
      items,
      customers,
      latePayer: late && late.pastDue > 0 ? { id: late.id, name: late.name, pastDue: late.pastDue } : null,
      hotLow,
      expired: inv.expired.length,
      expiring: inv.expiring.length,
    }),
  };
}

/* -------------------------------------------------------------- dashboard */

/** Home: today's figures, the 14-day bars, what needs the owner, and the latest bills (§6.1). */
export function dashboard(db: DbOrTx, today: IsoDay, backupWork: WorkItem[]): DashboardData {
  const from = addDays(today, -13);
  const input = loadReportInput(db, from, today);
  const s = summarize(loadReportInput(db, today, today));
  const y = summarize(loadReportInput(db, addDays(today, -1), addDays(today, -1)));
  const inv = loadInventory(db, today);
  const credit = customerList(db, today).filter((c) => !c.isWalkIn);
  const most = [...credit].sort((a, b) => b.balance - a.balance)[0];
  const late = [...credit].sort((a, b) => b.pastDue - a.pastDue)[0];
  // Products that never had stock are not "running low": the shop may simply not have entered them yet.
  const stocked = new Set(db.selectDistinct({ id: t.batches.productId }).from(t.batches).all().map((b) => b.id));
  const low = inv.rows.filter((r) => r.low && stocked.has(r.id));
  const orders = waitingCount(db);
  const onWay = db
    .select({ id: t.purchaseOrders.id, supplier: t.suppliers.name })
    .from(t.purchaseOrders)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.purchaseOrders.supplierId))
    .where(and(eq(t.purchaseOrders.status, "ordered"), isNull(t.purchaseOrders.deletedAt)))
    .orderBy(asc(t.purchaseOrders.date))
    .all();
  const n = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;

  const work: WorkItem[] = [...backupWork];
  if (orders) work.push({ tone: "ok", icon: "orders", title: `${n(orders, "order")} waiting`, detail: "From the customer screen or put on hold", action: "Open", to: "/sale?orders=1" });
  if (inv.expired.length)
    work.push({ tone: "bad", icon: "expired", title: `${n(inv.expired.length, "batch", "batches")} expired`, detail: `${inv.expired.slice(0, 2).map((b) => b.productName).join(", ")}. Not sold on new bills.`, action: "See", to: "/inventory?tab=batches&show=expired" });
  if (inv.expiring.length)
    work.push({ tone: "warn", icon: "expiring", title: `${n(inv.expiring.length, "batch", "batches")} expiring within 90 days`, detail: `${inv.expiring[0]!.productName} on ${formatDate(inv.expiring[0]!.expiryDate!)}`, action: "See", to: "/inventory?tab=batches&show=soon" });
  if (low.length) work.push({ tone: "warn", icon: "low", title: `${n(low.length, "product")} running low`, detail: low.slice(0, 2).map((r) => `${r.name} (${r.inStock} left)`).join(", "), action: "Order", to: "/inventory?tab=order" });
  if (onWay.length) work.push({ tone: "ok", icon: "purchase", title: `${n(onWay.length, "purchase")} on the way`, detail: onWay[0]!.supplier, action: "Receive", to: `/purchases/edit/${onWay[0]!.id}?arrived=1` });
  if (late && late.pastDue > 0) work.push({ tone: "bad", icon: "owes", title: `Collect from ${late.name}`, detail: `${formatRs(late.pastDue)} is past due.`, action: "Receive", to: `/customers/${late.id}?pay=1` });
  else if (most && most.balance > 0) work.push({ tone: "ok", icon: "owes", title: `${most.name} owes the most`, detail: formatRs(most.balance), action: "Receive", to: `/customers/${most.id}?pay=1` });

  return {
    today,
    business: getSettings(db).businessName,
    salesToday: s.soldFor,
    billsToday: s.bills,
    salesYesterday: y.soldFor,
    profitToday: s.profit,
    moneyInToday: s.moneyReceived - input.refunds.filter((x) => x.date === today).reduce((a, x) => a + x.amount, 0),
    creditToCollect: credit.reduce((x, c) => x + Math.max(0, c.balance), 0),
    owedToWholesalers: supplierBalances(db).filter((x) => !x.deleted).reduce((x, o) => x + Math.max(0, o.owed), 0),
    series: dailySeries(input, from, today),
    work,
    latest: latestSales(db, 7),
  };
}
