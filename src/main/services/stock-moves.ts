import { and, eq, gte, sql } from "drizzle-orm";
import { UserError } from "@shared/errors";
import type { Tx } from "../db/client";
import { batches, stockMoves, type MOVE_REASON } from "../db/schema";

export type MoveReason = (typeof MOVE_REASON)[number];

/**
 * The ONLY way stock changes (brief rule 5). Adds `qty` (negative to take out) to the
 * batch's cached quantity and writes the matching stock_moves row. Must run inside a
 * transaction: if stock would go below zero it throws, and the whole transaction rolls back.
 * Returns the batch's new quantity.
 */
export function moveStock(
  tx: Tx,
  m: { batchId: string; qty: number; reason: MoveReason; refTable?: string | null; refId?: string | null; note?: string | null; day?: string | null },
): number {
  if (!Number.isSafeInteger(m.qty) || m.qty === 0) throw new Error(`Invalid stock move qty ${m.qty}`);
  const row = tx
    .update(batches)
    .set({ qtyOnHand: sql`${batches.qtyOnHand} + ${m.qty}`, updatedAt: new Date().toISOString() })
    .where(and(eq(batches.id, m.batchId), gte(batches.qtyOnHand, -m.qty)))
    .returning({ qty: batches.qtyOnHand })
    .get();
  if (!row) throw new UserError("Not enough stock in this batch.");
  tx.insert(stockMoves)
    .values({ batchId: m.batchId, qty: m.qty, reason: m.reason, refTable: m.refTable ?? null, refId: m.refId ?? null, note: m.note ?? null, day: m.day ?? null })
    .run();
  return row.qty;
}
