/**
 * Customers and what they owe (brief §5).
 *
 * Balance = openingBalance + Σ(sale total − paid at sale) − Σ(payments in + tax deducted)
 *           − Σ(return total − cash refunded)
 * Past due = what is still unpaid on bills older than 30 days; payments and returns clear the
 * oldest amounts first (a positive opening balance counts as the oldest).
 */
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import type { CustomerOption, CustomerRow, CustomerType, StatementRow } from "@shared/api";
import { addDays, type IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { formatRs, type Paisa } from "@shared/money";
import type { CustomerInput, CustomerPaymentInput } from "@shared/schemas";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { audit, diff } from "./audit";
import { paymentsOf } from "./money";

export const PAST_DUE_DAYS = 30;

const C = `"customers"."id"`;
const owedOnBills = sql.raw(`coalesce((select sum(s.total - s.paid_at_sale) from sales s where s.customer_id = ${C} and s.deleted_at is null), 0)`);
const paidIn = sql.raw(`coalesce((select sum(p.amount + p.tax_deducted) from payments p where p.customer_id = ${C} and p.direction = 'in' and p.deleted_at is null), 0)`);
const returnedCredit = sql.raw(`coalesce((select sum(r.total - r.cash_refund) from returns r where r.customer_id = ${C} and r.deleted_at is null), 0)`);

export function customerBalance(db: DbOrTx, customerId: string): Paisa {
  const r = db
    .select({ owed: sql<number>`"customers"."opening_balance" + ${owedOnBills} - ${paidIn} - ${returnedCredit}` })
    .from(t.customers)
    .where(eq(t.customers.id, customerId))
    .get();
  if (!r) throw new UserError("Customer not found");
  return r.owed;
}

/** What screens call this customer. A person pays the pharmacy price, so `type` in the file stays "pharmacy". */
export const customerKind = (c: { type: "hospital" | "pharmacy" | "walkin"; isPerson: boolean }): CustomerType => (c.isPerson ? "person" : c.type);

/** Form values to columns. */
const columns = ({ type, openingBalance, ...v }: CustomerInput) => ({
  ...v,
  type: type === "person" ? ("pharmacy" as const) : type,
  isPerson: type === "person",
  ...(openingBalance === undefined ? {} : { openingBalance }),
});

/** Customers for pickers: the walk-in customer first, then by name. */
export function activeCustomers(db: DbOrTx): CustomerOption[] {
  return db
    .select({ id: t.customers.id, name: t.customers.name, type: t.customers.type, isPerson: t.customers.isPerson, location: t.customers.location, isWalkIn: t.customers.isWalkIn, balance: sql<number>`"customers"."opening_balance" + ${owedOnBills} - ${paidIn} - ${returnedCredit}` })
    .from(t.customers)
    .where(isNull(t.customers.deletedAt))
    .orderBy(sql`${t.customers.isWalkIn} desc`, sql`lower(${t.customers.name})`)
    .all()
    .map(({ isPerson, ...c }) => ({ ...c, type: customerKind({ type: c.type, isPerson }) }));
}

function assertNameFree(tx: Tx, name: string, exceptId?: string) {
  const dup = tx
    .select({ id: t.customers.id })
    .from(t.customers)
    .where(and(sql`lower(${t.customers.name}) = lower(${name})`, isNull(t.customers.deletedAt), exceptId ? sql`${t.customers.id} <> ${exceptId}` : undefined))
    .get();
  if (dup) throw new UserError("A customer with this name already exists", "name");
}

export function createCustomer(tx: Tx, v: CustomerInput) {
  assertNameFree(tx, v.name);
  const c = tx.insert(t.customers).values(columns(v)).returning().get();
  audit(tx, { action: "customer.create", entity: "customer", entityId: c.id, after: v });
  return { id: c.id, message: `${c.name} added` };
}

export function updateCustomer(tx: Tx, id: string, v: CustomerInput) {
  const cur = tx.select().from(t.customers).where(eq(t.customers.id, id)).get();
  if (!cur || cur.deletedAt) throw new UserError("Customer not found");
  if (cur.isWalkIn) throw new UserError("The walk-in customer can't be changed");
  assertNameFree(tx, v.name, id);
  const next = columns(v);
  const d = diff(cur, next);
  if (!d.changed) return { id, message: "Nothing changed" };
  tx.update(t.customers)
    .set({ ...next, updatedAt: new Date().toISOString() })
    .where(eq(t.customers.id, id))
    .run();
  audit(tx, { action: "customer.update", entity: "customer", entityId: id, before: d.before, after: d.after });
  return { id, message: `${v.name} saved` };
}

/** Soft delete. Their bills and payments stay, with what they owed; they can be put back. The walk-in customer can't be deleted. */
export function deleteCustomer(tx: Tx, id: string) {
  const cur = tx.select().from(t.customers).where(eq(t.customers.id, id)).get();
  if (!cur || cur.deletedAt) throw new UserError("Customer not found");
  if (cur.isWalkIn) throw new UserError("The walk-in customer can't be deleted");
  tx.update(t.customers).set({ deletedAt: new Date().toISOString() }).where(eq(t.customers.id, id)).run();
  audit(tx, { action: "customer.delete", entity: "customer", entityId: id, before: { name: cur.name, owed: customerBalance(tx, id) } });
  return { id, message: `${cur.name} deleted` };
}

export function restoreCustomer(tx: Tx, id: string) {
  const cur = tx.select().from(t.customers).where(eq(t.customers.id, id)).get();
  if (!cur?.deletedAt) throw new UserError("This customer is not deleted");
  assertNameFree(tx, cur.name, id);
  tx.update(t.customers).set({ deletedAt: null }).where(eq(t.customers.id, id)).run();
  audit(tx, { action: "customer.restore", entity: "customer", entityId: id, after: { name: cur.name } });
  return { id, message: `${cur.name} put back` };
}

/* ------------------------------------------------------------- list */

type Item = { id: string | null; invoiceNo: string; date: IsoDay | null; owed: number };

/** Applies credit to the oldest items first; returns what is left unpaid per item and the unused credit. */
function clearOldestFirst(items: Item[], credit: number) {
  let pool = credit;
  const left = items.map((it) => {
    const use = Math.min(pool, it.owed);
    pool -= use;
    return { ...it, unpaid: it.owed - use };
  });
  return { left, pool };
}

/** Every customer with balance, past due and ageing, by the same oldest-first rule. */
export function customerList(db: DbOrTx, today: IsoDay): CustomerRow[] {
  const cs = db.select().from(t.customers).where(isNull(t.customers.deletedAt)).orderBy(sql`${t.customers.isWalkIn} desc`, sql`lower(${t.customers.name})`).all();
  const bills = db
    .select({ id: t.sales.id, invoiceNo: t.sales.invoiceNo, customerId: t.sales.customerId, date: t.sales.date, owed: sql<number>`${t.sales.total} - ${t.sales.paidAtSale}` })
    .from(t.sales)
    .where(and(isNull(t.sales.deletedAt), sql`${t.sales.total} > ${t.sales.paidAtSale}`))
    .orderBy(asc(t.sales.date), asc(t.sales.createdAt))
    .all();
  const credits = db.all<{ customer_id: string; amount: number }>(sql`
    select customer_id, sum(amount) as amount from (
      select customer_id, amount + tax_deducted as amount from payments where direction = 'in' and deleted_at is null
      union all
      select customer_id, total - cash_refund from returns where deleted_at is null
    ) x group by customer_id`);
  const creditOf = new Map(credits.map((c) => [c.customer_id, c.amount]));
  const billsOf = new Map<string, Item[]>();
  for (const b of bills) billsOf.set(b.customerId, [...(billsOf.get(b.customerId) ?? []), b]);
  const cut30 = addDays(today, -PAST_DUE_DAYS);
  const cut60 = addDays(today, -60);
  const lastBill = new Map(db.all<{ id: string; day: IsoDay }>(sql`select customer_id as id, max(date) as day from sales where deleted_at is null group by customer_id`).map((x) => [x.id, x.day]));
  return cs.map((c) => {
    const items: Item[] = [...(c.openingBalance > 0 ? [{ id: null, invoiceNo: "Opening balance", date: null, owed: c.openingBalance }] : []), ...(billsOf.get(c.id) ?? [])];
    const { left, pool } = clearOldestFirst(items, (creditOf.get(c.id) ?? 0) + Math.max(0, -c.openingBalance));
    const ageing = { d0to30: 0, d31to60: 0, over60: 0 };
    let unpaid = 0;
    let pastDue = 0;
    for (const it of left) {
      if (it.unpaid <= 0) continue;
      unpaid += it.unpaid;
      if (it.date === null || it.date < cut30) pastDue += it.unpaid;
      if (it.date === null || it.date < cut60) ageing.over60 += it.unpaid;
      else if (it.date < cut30) ageing.d31to60 += it.unpaid;
      else ageing.d0to30 += it.unpaid;
    }
    const oldest = left.find((i) => i.unpaid > 0) ?? null;
    return {
      id: c.id,
      name: c.name,
      type: customerKind(c),
      lastBill: lastBill.get(c.id) ?? null,
      location: c.location,
      phone: c.phone,
      whatsapp: c.whatsapp,
      email: c.email,
      openingBalance: c.openingBalance,
      isWalkIn: c.isWalkIn,
      balance: unpaid - pool,
      pastDue,
      ageing,
      oldest: oldest ? { saleId: oldest.id, invoiceNo: oldest.invoiceNo, date: oldest.date, unpaid: oldest.unpaid } : null,
    };
  });
}

/* --------------------------------------------------------- statement */

const METHOD: Record<string, string> = { cash: "cash", jazzcash: "JazzCash", bank: "bank", credit: "credit" };

/** Everything that happened with a customer, oldest first, with the balance after each (§6.7). */
export function customerStatement(db: DbOrTx, customerId: string): StatementRow[] {
  const c = db.select().from(t.customers).where(eq(t.customers.id, customerId)).get();
  if (!c) throw new UserError("Customer not found");
  const sales = db.select().from(t.sales).where(and(eq(t.sales.customerId, customerId), isNull(t.sales.deletedAt))).all();
  const rets = db.select({ r: t.returns, invoiceNo: t.sales.invoiceNo }).from(t.returns).innerJoin(t.sales, eq(t.sales.id, t.returns.saleId)).where(and(eq(t.returns.customerId, customerId), isNull(t.returns.deletedAt))).all();
  return runningStatement(c.openingBalance, [
    ...sales.map((s) => ({
      kind: "sale" as const,
      id: s.id,
      date: s.date,
      at: s.createdAt,
      entry: `Bill ${s.invoiceNo}${s.paymentMethod === "credit" ? (s.paidAtSale ? `, ${formatRs(s.paidAtSale)} paid now` : ", on credit") : `, paid by ${METHOD[s.paymentMethod]}`}`,
      saleId: s.id,
      bill: s.total,
      paid: s.paidAtSale,
    })),
    ...paymentsOf(db, "customerId", customerId).map((p) => ({
      kind: "payment" as const,
      id: p.id,
      date: p.date,
      at: p.createdAt,
      entry: `Payment, ${METHOD[p.method]}${p.taxDeducted ? ` (+ income tax deducted ${formatRs(p.taxDeducted)})` : ""}${p.note ? `, ${p.note}` : ""}`,
      saleId: null,
      bill: 0,
      paid: p.amount + p.taxDeducted,
    })),
    ...rets.map(({ r, invoiceNo }) => ({
      kind: "return" as const,
      id: r.id,
      date: r.date,
      at: r.createdAt,
      entry: r.cashRefund ? `Return on ${invoiceNo}, money given back` : `Return on ${invoiceNo}`,
      saleId: r.saleId,
      bill: 0,
      paid: r.total - r.cashRefund,
    })),
  ]);
}

/** Sorts entries by day, then by when they were typed, and works out the balance after each. */
export function runningStatement(opening: Paisa, rows: (Omit<StatementRow, "balance" | "date"> & { date: IsoDay; at: string })[]): StatementRow[] {
  const sorted = [...rows].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  let bal = opening;
  const out: StatementRow[] = [];
  if (opening) out.push({ kind: "opening", id: null, date: null, entry: "Opening balance", saleId: null, bill: Math.max(0, opening), paid: Math.max(0, -opening), balance: bal });
  for (const { at: _at, ...r } of sorted) {
    bal += r.bill - r.paid;
    out.push({ ...r, balance: bal });
  }
  return out;
}

/* ----------------------------------------------------------- payments */

/**
 * A payment from a customer. More than they owe is an advance: their next bills use it up.
 * Tax deducted is for hospitals only (§5).
 */
export function receivePayment(tx: Tx, v: CustomerPaymentInput, today: IsoDay) {
  if (v.date > today) throw new UserError("The date can't be in the future", "date");
  const c = tx.select().from(t.customers).where(eq(t.customers.id, v.customerId)).get();
  if (!c || c.deletedAt) throw new UserError("Customer not found");
  if (c.isWalkIn) throw new UserError("Walk-in customers pay at the counter; there is nothing to collect");
  if (v.taxDeducted && c.type !== "hospital") throw new UserError("Only hospitals deduct income tax", "taxDeducted");
  const total = v.amount + v.taxDeducted;
  if (total <= 0) throw new UserError("Enter the amount received", "amount");
  const balance = customerBalance(tx, c.id);
  const p = tx
    .insert(t.payments)
    .values({ direction: "in", customerId: c.id, amount: v.amount, taxDeducted: v.taxDeducted, method: v.method, date: v.date, note: v.note })
    .returning({ id: t.payments.id })
    .get();
  audit(tx, { action: "payment.receive", entity: "payment", entityId: p.id, after: { customer: c.name, ...v } });
  const after = balance - total;
  return { id: p.id, balanceAfter: after, message: `Received ${formatRs(total)} from ${c.name}. ${after > 0 ? `Still owed: ${formatRs(after)}.` : after < 0 ? `Paid ${formatRs(-after)} in advance.` : "Fully paid."}` };
}
