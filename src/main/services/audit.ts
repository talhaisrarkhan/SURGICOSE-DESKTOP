import type { DbOrTx } from "../db/client";
import { auditLog } from "../db/schema";

export type AuditEntry = {
  action: string; // e.g. "settings.update", "product.price_change", "batch.stop_sale"
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
};

const json = (v: unknown) => (v === undefined || v === null ? null : JSON.stringify(v));

/** Writes one audit_log row. Call it inside the same transaction as the change. */
export function audit(tx: DbOrTx, e: AuditEntry): void {
  tx.insert(auditLog)
    .values({ action: e.action, entity: e.entity, entityId: e.entityId ?? null, before: json(e.before), after: json(e.after) })
    .run();
}

/** Only the keys whose values changed, for compact before/after rows. */
export function diff<T extends Record<string, unknown>>(before: T, after: Partial<T>) {
  const b: Partial<T> = {};
  const a: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a, changed: Object.keys(a).length > 0 };
}
