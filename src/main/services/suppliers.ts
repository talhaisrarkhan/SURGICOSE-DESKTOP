import { sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";

export type SupplierBalance = { id: string; name: string; deleted: boolean; owed: number };

/**
 * What you owe each wholesaler (brief §5): opening balance + received purchase totals
 * − stock returned − payments out + refunds received. Below zero: they owe you.
 * Every outer column in the subqueries is qualified with "suppliers" (web-app lesson).
 */
export function supplierBalances(db: DbOrTx): SupplierBalance[] {
  const rows = db.all<{ id: string; name: string; deleted_at: string | null; owed: number }>(sql`
    select "suppliers"."id", "suppliers"."name", "suppliers"."deleted_at",
      "suppliers"."opening_balance"
      + coalesce((select sum(pl.qty_received * pl.rate) from purchase_lines pl join purchase_orders po on po.id = pl.purchase_order_id
                  where po.supplier_id = "suppliers"."id" and po.status = 'received' and po.deleted_at is null), 0)
      - coalesce((select sum(sr.total) from supplier_returns sr where sr.supplier_id = "suppliers"."id" and sr.deleted_at is null), 0)
      - coalesce((select sum(p.amount) from payments p where p.direction = 'out' and p.supplier_id = "suppliers"."id" and p.deleted_at is null), 0)
      + coalesce((select sum(r.amount) from supplier_refunds r where r.supplier_id = "suppliers"."id" and r.deleted_at is null), 0) as owed
    from suppliers order by "suppliers"."name"`);
  return rows.map((r) => ({ id: r.id, name: r.name, deleted: r.deleted_at !== null, owed: Number(r.owed) }));
}
