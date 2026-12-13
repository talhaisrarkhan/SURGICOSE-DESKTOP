import { sql } from "drizzle-orm";
import { today } from "@shared/dates";
import type { DataSummary } from "@shared/api";
import type { DbOrTx } from "../db/client";
import { supplierBalances } from "./suppliers";

/** What is in the data file now. Shown on the dashboard until Milestone 8 builds the full one. */
export function dataSummary(db: DbOrTx): DataSummary {
  const now = today();
  const one = <T>(q: ReturnType<typeof sql>) => db.get<T>(q)!;
  const p = one<{ n: number; photos: number }>(sql`select count(*) as n, (select count(*) from product_images) as photos from products where deleted_at is null`);
  const b = one<{ n: number; units: number; value: number }>(sql`
    select count(*) as n, coalesce(sum(qty_on_hand), 0) as units, coalesce(sum(qty_on_hand * cost), 0) as value
    from batches where status = 'ok' and qty_on_hand > 0 and (expiry_date is null or expiry_date > ${now})`);
  const owed = supplierBalances(db).filter((s) => !s.deleted);
  return {
    products: Number(p.n),
    productsWithPhoto: Number(p.photos),
    batches: Number(b.n),
    unitsInStock: Number(b.units),
    stockValue: Number(b.value),
    wholesalers: owed.length,
    owedToWholesalers: owed.reduce((t, s) => t + Math.max(0, s.owed), 0),
  };
}
