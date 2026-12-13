import { sql } from "drizzle-orm";
import { today } from "@shared/dates";
import type { BackupStatus, DataSummary, WorkItem } from "@shared/api";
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

/**
 * Today's work (§6.1). Milestone 2 adds the backup warning; later milestones add past-due
 * customers, expired and expiring batches and low stock.
 */
export function workItems(backup: BackupStatus, now = new Date()): WorkItem[] {
  const items: WorkItem[] = [];
  if (!backup.secondary) {
    items.push({ tone: "bad", title: "Backups are only on this PC", detail: "Choose a second backup folder, such as a USB drive or Google Drive.", to: "/settings" });
  } else if (backup.secondaryMissing) {
    items.push({ tone: "bad", title: "Second backup folder not found", detail: `Plug in the drive or check ${backup.secondary}.`, to: "/settings" });
  } else if (backup.secondaryStale) {
    const days = backup.lastSecondaryAt ? Math.floor((now.getTime() - Date.parse(backup.lastSecondaryAt)) / 864e5) : null;
    items.push({ tone: "bad", title: days === null ? "No backup in the second folder yet" : `Last backup to the second folder was ${days} days ago`, detail: "Open Settings and press Back up now.", to: "/settings" });
  }
  return items;
}
