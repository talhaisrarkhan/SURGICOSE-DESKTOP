/**
 * Loads the rows the report maths in shared/report.ts needs, for one period (brief §6.10),
 * and the dashboard (§6.1).
 */
import { and, asc, between, desc, eq, isNull, sql } from "drizzle-orm";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import type { DashboardData, WorkItem } from "@shared/api";
import { addDays, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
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
import type { ExpenseInput } from "@shared/schemas";
import { audit } from "./audit";
import { customerList } from "./customers";
import { getSettings } from "./settings";
import { highDemand, loadInventory } from "./stock-queries";

const category = sql<string>`coalesce(${t.categories.name}, 'Other')`;

export function loadReportInput(db: DbOrTx, from: IsoDay, to: IsoDay): ReportInput {
  const lines: SoldLine[] = db
    .select({
      saleId: t.sales.id,
      invoiceNo: t.sales.invoiceNo,
      date: t.sales.date,
      customerId: t.customers.id,
      customer: t.customers.name,
      customerType: t.customers.type,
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
    .where(between(t.sales.date, from, to))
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
      customerType: t.customers.type,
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
    .where(between(t.returns.date, from, to))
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
    .where(between(t.sales.date, from, to))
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
    .where(and(eq(t.payments.direction, "in"), between(t.payments.date, from, to)))
    .all();

  const paymentsOut = db
    .select({ date: t.payments.date, supplier: t.suppliers.name, amount: t.payments.amount, method: t.payments.method, note: t.payments.note })
    .from(t.payments)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.payments.supplierId))
    .where(and(eq(t.payments.direction, "out"), between(t.payments.date, from, to)))
    .all();

  const refunds = db
    .select({ date: t.returns.date, customer: t.customers.name, invoiceNo: t.sales.invoiceNo, amount: t.returns.cashRefund, method: sql<string>`coalesce(${t.returns.refundMethod}, 'cash')` })
    .from(t.returns)
    .innerJoin(t.sales, eq(t.sales.id, t.returns.saleId))
    .innerJoin(t.customers, eq(t.customers.id, t.returns.customerId))
    .where(and(between(t.returns.date, from, to), sql`${t.returns.cashRefund} > 0`))
    .all();

  const supplierRefunds = db
    .select({ date: t.supplierRefunds.date, supplier: t.suppliers.name, amount: t.supplierRefunds.amount, method: t.supplierRefunds.method, note: t.supplierRefunds.note })
    .from(t.supplierRefunds)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierRefunds.supplierId))
    .where(between(t.supplierRefunds.date, from, to))
    .all();

  return { lines, returns, sales, expenses, paymentsIn, paymentsOut, refunds, supplierRefunds };
}

/** Cash and bank: opening cash + all money in − all money out, up to the end of `to`. */
export function cashPosition(db: DbOrTx, to: IsoDay): number {
  const r = db.get<{ cash: number }>(sql`
    select
      coalesce((select sum(paid_at_sale) from sales where date <= ${to}), 0)
      + coalesce((select sum(amount) from payments where direction = 'in' and date <= ${to}), 0)
      + coalesce((select sum(amount) from supplier_refunds where date <= ${to}), 0)
      - coalesce((select sum(amount) from payments where direction = 'out' and date <= ${to}), 0)
      - coalesce((select sum(cash_refund) from returns where date <= ${to}), 0)
      - coalesce((select sum(amount) from expenses where deleted_at is null and date <= ${to}), 0)
      as cash`);
  return getSettings(db).openingCash + (r?.cash ?? 0);
}

/** Everything the Reports page, the WhatsApp text and the Excel file show. */
export function buildReport(db: DbOrTx, kind: PeriodKind, end: IsoDay, today: IsoDay): Report {
  const { now, prev } = periodOf(kind, end, today);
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

  const prevText = kind === "daily" ? "the day before" : `the ${kind} days before`;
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
    credit: credit.map((c) => ({ id: c.id, name: c.name, type: c.type, location: c.location, balance: c.balance, pastDue: c.pastDue, ageing: c.ageing })),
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

/* --------------------------------------------------------------- expenses */

/** Rent, tea, transport… Counted in Reports as Expenses. Future dates are refused. */
export function createExpense(tx: Tx, v: ExpenseInput, today: IsoDay) {
  if (v.date > today) throw new UserError("The date can't be in the future", "date");
  if (v.amount <= 0) throw new UserError("Enter the amount", "amount");
  const e = tx.insert(t.expenses).values(v).returning({ id: t.expenses.id }).get();
  audit(tx, { action: "expense.create", entity: "expense", entityId: e.id, after: v });
  return { id: e.id, message: `Expense saved: ${v.title}` };
}

/* -------------------------------------------------------------- dashboard */

/** The dashboard tiles, the 30-day chart, Today's work, low stock and latest bills (§6.1). */
export function dashboard(db: DbOrTx, today: IsoDay, backupWork: WorkItem[]): DashboardData {
  const from = addDays(today, -29);
  const input = loadReportInput(db, from, today);
  const series = dailySeries(input, from, today);
  const day = loadReportInput(db, today, today);
  const s = summarize(day);
  const inv = loadInventory(db, today);
  const credit = customerList(db, today).filter((c) => !c.isWalkIn);
  const late = [...credit].sort((a, b) => b.pastDue - a.pastDue)[0];
  const low = inv.rows.filter((r) => r.low);

  const work: WorkItem[] = [...backupWork];
  if (late && late.pastDue > 0) work.push({ tone: "bad", title: `Collect from ${late.name}`, detail: `${formatRs(late.pastDue)} is past due.`, to: `/customers?c=${late.id}` });
  if (inv.expired.length)
    work.push({ tone: "bad", title: `${inv.expired.length} expired batch${inv.expired.length === 1 ? "" : "es"} on the shelf`, detail: "Write them off or return them.", to: "/inventory?tab=dead" });
  if (inv.expiring.length)
    work.push({ tone: "warn", title: `${inv.expiring.length} batch${inv.expiring.length === 1 ? "" : "es"} expiring within 90 days`, detail: "Sell these first.", to: "/inventory?tab=near" });
  if (low.length) work.push({ tone: "warn", title: `${low.length} product${low.length === 1 ? " is" : "s are"} below minimum`, detail: low.slice(0, 3).map((r) => r.name).join(", "), to: "/inventory?tab=low" });

  const latest = db
    .select({ id: t.sales.id, invoiceNo: t.sales.invoiceNo, date: t.sales.date, total: t.sales.total, method: t.sales.paymentMethod, customer: t.customers.name })
    .from(t.sales)
    .innerJoin(t.customers, eq(t.customers.id, t.sales.customerId))
    .orderBy(desc(t.sales.createdAt))
    .limit(6)
    .all();

  return {
    today,
    salesToday: s.soldFor,
    billsToday: s.bills,
    profitToday: s.profit,
    expensesToday: s.expenses,
    stockValue: inv.stockValue,
    products: inv.rows.length,
    creditToCollect: credit.reduce((x, c) => x + Math.max(0, c.balance), 0),
    pastDue: credit.reduce((x, c) => x + c.pastDue, 0),
    series,
    work: work.slice(0, 4),
    low: low.slice(0, 8).map((r) => ({ id: r.id, name: r.name, unit: r.unit, inStock: r.inStock, minStock: r.minStock })),
    latest,
  };
}
