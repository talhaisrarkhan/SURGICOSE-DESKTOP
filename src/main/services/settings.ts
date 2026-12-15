import { eq } from "drizzle-orm";
import { BusinessInput, TaxInput, WarrantyInput } from "@shared/schemas";
import type { SettingsView } from "@shared/api";
import type { z } from "zod";
import type { Db, DbOrTx } from "../db/client";
import { settings } from "../db/schema";
import { audit, diff } from "./audit";

export function getSettings(db: DbOrTx): typeof settings.$inferSelect {
  const row = db.select().from(settings).where(eq(settings.id, 1)).get();
  if (!row) throw new Error("The settings row is missing");
  return row;
}

export function settingsView(db: DbOrTx): SettingsView {
  const s = getSettings(db);
  return {
    businessName: s.businessName,
    address: s.address,
    phone: s.phone,
    salesTaxEnabled: s.salesTaxEnabled,
    salesTaxRateBp: s.salesTaxRateBp,
    openingCash: s.openingCash,
    startDate: s.startDate,
    invoicePrefix: s.invoicePrefix,
    warrantyName: s.warrantyName,
    warrantyFather: s.warrantyFather,
    warrantyCnic: s.warrantyCnic,
    warrantyNotes: s.warrantyNotes,
  };
}

export function saveBusiness(db: Db, input: z.output<typeof BusinessInput>): { changed: boolean } {
  return db.transaction((tx) => {
    const cur = getSettings(tx);
    const d = diff(cur, input);
    if (!d.changed) return { changed: false };
    tx.update(settings).set(input).where(eq(settings.id, 1)).run();
    audit(tx, { action: "settings.update", entity: "settings", entityId: "1", before: d.before, after: d.after });
    return { changed: true };
  });
}

/** The warranty printed on every bill. Notes are kept line by line, blank lines dropped. */
export function saveWarranty(db: Db, input: z.output<typeof WarrantyInput>): { changed: boolean } {
  const next = { ...input, warrantyNotes: input.warrantyNotes.split("\n").map((l) => l.trim()).filter(Boolean).join("\n") };
  return db.transaction((tx) => {
    const cur = getSettings(tx);
    const d = diff(cur, next);
    if (!d.changed) return { changed: false };
    tx.update(settings).set(next).where(eq(settings.id, 1)).run();
    audit(tx, { action: "settings.warranty", entity: "settings", entityId: "1", before: d.before, after: d.after });
    return { changed: true };
  });
}

export function saveTax(db: Db, input: z.output<typeof TaxInput>): { changed: boolean; message: string } {
  const next = { salesTaxEnabled: input.salesTaxEnabled, salesTaxRateBp: input.salesTaxRate };
  return db.transaction((tx) => {
    const cur = getSettings(tx);
    const d = diff(cur, next);
    if (!d.changed) return { changed: false, message: "Nothing changed" };
    tx.update(settings).set(next).where(eq(settings.id, 1)).run();
    audit(tx, { action: "settings.sales_tax", entity: "settings", entityId: "1", before: d.before, after: d.after });
    return { changed: true, message: next.salesTaxEnabled ? `Sales tax on at ${next.salesTaxRateBp / 100}%` : "Sales tax off" };
  });
}
