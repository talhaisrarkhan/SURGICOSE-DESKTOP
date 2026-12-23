/**
 * Deleted items. Deleting anything only marks it: it leaves every list and total, and can be
 * put back from here. "Delete for good" stops listing it, and nothing more: the record stays
 * in the data file, because financial records are never erased and old bills keep the names
 * they were made with.
 */
import { and, eq, isNotNull, notInArray, sql } from "drizzle-orm";
import type { BinItem, BinKind } from "@shared/api";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";
import { audit } from "./audit";
import { restoreCustomer } from "./customers";
import { restoreCategory, restoreProduct, restoreStockChange } from "./inventory";
import { restoreExpense, restoreMoney } from "./money";
import { restorePurchase, restoreSupplier, restoreSupplierReturn } from "./purchases";
import { restoreReturn, restoreSale } from "./sales";

const RESTORE: Record<BinKind, (tx: Tx, id: string) => { message: string }> = {
  sale: restoreSale,
  return: restoreReturn,
  product: restoreProduct,
  customer: restoreCustomer,
  supplier: restoreSupplier,
  purchase: restorePurchase,
  sent_back: restoreSupplierReturn,
  payment: restoreMoney,
  expense: restoreExpense,
  stock: restoreStockChange,
  category: restoreCategory,
};

export function listBin(db: DbOrTx): BinItem[] {
  return db.all<BinItem>(sql`
    select * from (
      select 'sale' as kind, s.id, s.invoice_no || ', ' || c.name as name, s.total as amount, s.deleted_at as deletedAt from sales s join customers c on c.id = s.customer_id
      union all select 'return', r.id, c.name || ', bill ' || s.invoice_no, r.total, r.deleted_at from returns r join customers c on c.id = r.customer_id join sales s on s.id = r.sale_id
      union all select 'product', id, name, null, deleted_at from products
      union all select 'customer', id, name, null, deleted_at from customers
      union all select 'supplier', id, name, null, deleted_at from suppliers
      union all select 'purchase', po.id, coalesce(nullif(po.bill_ref, ''), po.number) || ', ' || s.name,
        (select coalesce(sum(case when po.status = 'received' then pl.qty_received else pl.qty_ordered end * pl.rate), 0) from purchase_lines pl where pl.purchase_order_id = po.id), po.deleted_at
        from purchase_orders po join suppliers s on s.id = po.supplier_id
      union all select 'sent_back', r.id, s.name, r.total, r.deleted_at from supplier_returns r join suppliers s on s.id = r.supplier_id
      union all select 'payment', p.id, coalesce(c.name, s.name), p.amount, p.deleted_at from payments p left join customers c on c.id = p.customer_id left join suppliers s on s.id = p.supplier_id
      union all select 'payment', r.id, s.name, r.amount, r.deleted_at from supplier_refunds r join suppliers s on s.id = r.supplier_id
      union all select 'expense', id, title, amount, deleted_at from expenses
      union all select 'stock', m.id, p.name || ', ' || coalesce(m.note, 'Stock change') || ' (' || m.qty || ')', null, m.undone_at from stock_moves m join batches b on b.id = m.batch_id join products p on p.id = b.product_id
      union all select 'category', id, name, null, deleted_at from categories
    ) x where x.deletedAt is not null and x.id not in (select ref_id from bin_hidden)
    order by x.deletedAt desc`);
}

export const restoreFromBin = (tx: Tx, kind: BinKind, id: string) => RESTORE[kind](tx, id);

/** Takes one item, or everything, off the Deleted items list for good. */
export function hideFromBin(tx: Tx, only?: { kind: BinKind; id: string }) {
  const items = listBin(tx).filter((x) => !only || (x.kind === only.kind && x.id === only.id));
  for (const x of items) {
    tx.insert(t.binHidden).values({ refId: x.id, kind: x.kind }).onConflictDoNothing().run();
    // Its code can be used for a new product now.
    if (x.kind === "product") tx.update(t.products).set({ sku: sql`${t.products.sku} || '~' || substr(${t.products.id}, 1, 8)` }).where(and(eq(t.products.id, x.id), isNotNull(t.products.deletedAt))).run();
    audit(tx, { action: "bin.delete_for_good", entity: x.kind, entityId: x.id, before: { name: x.name, amount: x.amount } });
  }
  return { message: only ? "Deleted for good" : "Deleted items emptied" };
}

/** Recent changes, for Settings: the audit log in the owner's words. */
export function recentChanges(db: DbOrTx, limit = 25) {
  return db
    .select({ id: t.auditLog.id, at: t.auditLog.createdAt, action: t.auditLog.action, before: t.auditLog.before, after: t.auditLog.after })
    .from(t.auditLog)
    .where(notInArray(t.auditLog.action, ["app.seed", "app.clear_starter"]))
    .orderBy(sql`${t.auditLog.createdAt} desc`, sql`rowid desc`)
    .limit(limit)
    .all();
}
