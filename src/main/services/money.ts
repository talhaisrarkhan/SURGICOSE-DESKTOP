/**
 * The Money page: expenses, and every payment with customers and wholesalers. All of them can
 * be changed, deleted (kept in the file, see bin.ts) and put back; balances and reports follow.
 */
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { ExpenseRow, MoneyEntry } from "@shared/api";
import type { IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { formatRs } from "@shared/money";
import type { EditMoneyInput, ExpenseInput } from "@shared/schemas";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { audit, diff } from "./audit";

const nowIso = () => new Date().toISOString();
const notFuture = (date: IsoDay, today: IsoDay) => {
  if (date > today) throw new UserError("The date can't be in the future", "date");
};

/* --------------------------------------------------------------- expenses */

/** Rent, tea, transport… Counted in Reports as Expenses. Future dates are refused. */
export function createExpense(tx: Tx, v: ExpenseInput, today: IsoDay) {
  notFuture(v.date, today);
  if (v.amount <= 0) throw new UserError("Enter the amount", "amount");
  const e = tx.insert(t.expenses).values(v).returning({ id: t.expenses.id }).get();
  audit(tx, { action: "expense.create", entity: "expense", entityId: e.id, after: v });
  return { id: e.id, message: `Expense saved: ${v.title}` };
}

export function updateExpense(tx: Tx, id: string, v: ExpenseInput, today: IsoDay) {
  notFuture(v.date, today);
  if (v.amount <= 0) throw new UserError("Enter the amount", "amount");
  const cur = tx.select().from(t.expenses).where(eq(t.expenses.id, id)).get();
  if (!cur || cur.deletedAt) throw new UserError("This expense was deleted");
  const d = diff(cur, v);
  if (!d.changed) return { id, message: "Nothing changed" };
  tx.update(t.expenses).set(v).where(eq(t.expenses.id, id)).run();
  audit(tx, { action: "expense.update", entity: "expense", entityId: id, before: { title: cur.title, ...d.before }, after: d.after });
  return { id, message: `Expense changed: ${v.title}` };
}

export function deleteExpense(tx: Tx, id: string) {
  const cur = tx.select().from(t.expenses).where(eq(t.expenses.id, id)).get();
  if (!cur || cur.deletedAt) throw new UserError("This expense was already deleted");
  tx.update(t.expenses).set({ deletedAt: nowIso() }).where(eq(t.expenses.id, id)).run();
  audit(tx, { action: "expense.delete", entity: "expense", entityId: id, before: { title: cur.title, amount: cur.amount, date: cur.date } });
  return { id, message: `${cur.title} deleted` };
}

export function restoreExpense(tx: Tx, id: string) {
  const cur = tx.select().from(t.expenses).where(eq(t.expenses.id, id)).get();
  if (!cur?.deletedAt) throw new UserError("This expense is not deleted");
  tx.update(t.expenses).set({ deletedAt: null }).where(eq(t.expenses.id, id)).run();
  audit(tx, { action: "expense.restore", entity: "expense", entityId: id, after: { title: cur.title, amount: cur.amount } });
  return { id, message: `${cur.title} put back` };
}

export const listExpenses = (db: DbOrTx): ExpenseRow[] =>
  db
    .select({ id: t.expenses.id, date: t.expenses.date, title: t.expenses.title, amount: t.expenses.amount, method: t.expenses.method })
    .from(t.expenses)
    .where(isNull(t.expenses.deletedAt))
    .orderBy(desc(t.expenses.date), desc(t.expenses.createdAt))
    .all();

/* --------------------------------------------------------------- payments */

/** Every live payment, newest first: from customers, to wholesalers, and back from wholesalers. */
export function listPayments(db: DbOrTx): MoneyEntry[] {
  const pays = db
    .select({ p: t.payments, customer: t.customers.name, supplier: t.suppliers.name })
    .from(t.payments)
    .leftJoin(t.customers, eq(t.customers.id, t.payments.customerId))
    .leftJoin(t.suppliers, eq(t.suppliers.id, t.payments.supplierId))
    .where(isNull(t.payments.deletedAt))
    .all();
  const backs = db
    .select({ r: t.supplierRefunds, supplier: t.suppliers.name })
    .from(t.supplierRefunds)
    .innerJoin(t.suppliers, eq(t.suppliers.id, t.supplierRefunds.supplierId))
    .where(isNull(t.supplierRefunds.deletedAt))
    .all();
  const rows = [
    ...pays.map(({ p, customer, supplier }) => ({
      at: p.createdAt,
      id: p.id,
      kind: p.customerId ? ("customer" as const) : ("supplier" as const),
      partyId: (p.customerId ?? p.supplierId)!,
      party: customer ?? supplier ?? "",
      moneyIn: p.direction === "in",
      date: p.date,
      amount: p.amount,
      taxDeducted: p.taxDeducted,
      method: p.method,
      note: p.note,
    })),
    ...backs.map(({ r, supplier }) => ({ at: r.createdAt, id: r.id, kind: "refund" as const, partyId: r.supplierId, party: supplier, moneyIn: true, date: r.date, amount: r.amount, taxDeducted: 0, method: r.method, note: r.note })),
  ];
  rows.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.at < b.at ? 1 : -1));
  return rows.map(({ at: _at, ...r }) => r);
}

/** A payment id is either a row of `payments` or a refund from a wholesaler. */
function find(tx: Tx, id: string) {
  const p = tx.select().from(t.payments).where(eq(t.payments.id, id)).get();
  if (p) return { table: "payments" as const, row: p };
  const r = tx.select().from(t.supplierRefunds).where(eq(t.supplierRefunds.id, id)).get();
  if (r) return { table: "refunds" as const, row: r };
  throw new UserError("Payment not found");
}

export function updateMoney(tx: Tx, v: EditMoneyInput, today: IsoDay) {
  notFuture(v.date, today);
  const f = find(tx, v.id);
  if (f.row.deletedAt) throw new UserError("This payment was deleted. You can put it back from Deleted items.");
  const next = { amount: v.amount, method: v.method, date: v.date, note: v.note };
  if (f.table === "payments") {
    const isCustomer = f.row.customerId !== null;
    if (v.taxDeducted) {
      const c = isCustomer ? tx.select({ type: t.customers.type }).from(t.customers).where(eq(t.customers.id, f.row.customerId!)).get() : null;
      if (c?.type !== "hospital") throw new UserError("Only hospitals deduct income tax", "taxDeducted");
    }
    if (v.amount + v.taxDeducted <= 0) throw new UserError("Enter the amount", "amount");
    tx.update(t.payments).set({ ...next, taxDeducted: v.taxDeducted }).where(eq(t.payments.id, v.id)).run();
  } else {
    if (v.amount <= 0) throw new UserError("Enter the amount", "amount");
    tx.update(t.supplierRefunds).set(next).where(eq(t.supplierRefunds.id, v.id)).run();
  }
  const d = diff(f.row as Record<string, unknown>, { ...next, ...(f.table === "payments" ? { taxDeducted: v.taxDeducted } : {}) });
  if (!d.changed) return { id: v.id, message: "Nothing changed" };
  audit(tx, { action: "payment.update", entity: "payment", entityId: v.id, before: d.before, after: d.after });
  return { id: v.id, message: "Payment changed" };
}

export function deleteMoney(tx: Tx, id: string) {
  const f = find(tx, id);
  if (f.row.deletedAt) throw new UserError("This payment was already deleted");
  setDeleted(tx, f.table, id, nowIso());
  audit(tx, { action: "payment.delete", entity: "payment", entityId: id, before: { amount: f.row.amount, date: f.row.date } });
  return { id, message: `Payment of ${formatRs(f.row.amount)} deleted` };
}

export function restoreMoney(tx: Tx, id: string) {
  const f = find(tx, id);
  if (!f.row.deletedAt) throw new UserError("This payment is not deleted");
  setDeleted(tx, f.table, id, null);
  audit(tx, { action: "payment.restore", entity: "payment", entityId: id, after: { amount: f.row.amount, date: f.row.date } });
  return { id, message: "Payment put back" };
}

function setDeleted(tx: Tx, table: "payments" | "refunds", id: string, deletedAt: string | null) {
  if (table === "payments") tx.update(t.payments).set({ deletedAt }).where(eq(t.payments.id, id)).run();
  else tx.update(t.supplierRefunds).set({ deletedAt }).where(eq(t.supplierRefunds.id, id)).run();
}

/** Payments one party made or got, for their statement. */
export const paymentsOf = (db: DbOrTx, key: "customerId" | "supplierId", id: string) =>
  db
    .select()
    .from(t.payments)
    .where(and(eq(t.payments[key], id), isNull(t.payments.deletedAt)))
    .orderBy(sql`rowid`)
    .all();
