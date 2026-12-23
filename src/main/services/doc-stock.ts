/**
 * The stock effect of one document (a bill, a return, a purchase, stock sent back).
 *
 * `setDocStock` is told what the document should have moved, compares that with what it has
 * moved so far, and writes only the difference through moveStock. So saving, editing,
 * deleting (nothing wanted) and putting back all use the same code, stock_moves stays
 * append-only, and a batch's quantity is always the sum of its moves.
 */
import { and, eq, gt, inArray, sql } from "drizzle-orm";
import { UserError } from "@shared/errors";
import type { Tx } from "../db/client";
import * as t from "../db/schema";
import { moveStock, type MoveReason } from "./stock-moves";

export type DocTable = "sales" | "returns" | "purchase_orders" | "supplier_returns";
export type WantedMove = { batchId: string; reason: MoveReason; qty: number };

export function setDocStock(tx: Tx, refTable: DocTable, refId: string, wanted: WantedMove[], note: string | null = null) {
  const key = (m: { batchId: string; reason: string }) => `${m.batchId}|${m.reason}`;
  const diff = new Map<string, WantedMove>();
  const add = (m: WantedMove, sign: 1 | -1) => {
    const d = diff.get(key(m)) ?? { batchId: m.batchId, reason: m.reason, qty: 0 };
    d.qty += sign * m.qty;
    diff.set(key(m), d);
  };
  for (const w of wanted) add(w, 1);
  const have = tx
    .select({ batchId: t.stockMoves.batchId, reason: t.stockMoves.reason, qty: sql<number>`sum(${t.stockMoves.qty})` })
    .from(t.stockMoves)
    .where(and(eq(t.stockMoves.refTable, refTable), eq(t.stockMoves.refId, refId)))
    .groupBy(t.stockMoves.batchId, t.stockMoves.reason)
    .all();
  for (const h of have) add(h, -1);

  // Stock coming in first, so a batch that both gains and loses never dips below zero on the way.
  const moves = [...diff.values()].filter((m) => m.qty !== 0).sort((a, b) => b.qty - a.qty);
  for (const m of moves) {
    if (m.qty < 0) assertLeft(tx, m.batchId, -m.qty);
    moveStock(tx, { ...m, refTable, refId, note });
  }
  reviveBatches(tx, moves.map((m) => m.batchId));
}

/** A clear reason when a change would take a batch below zero. */
export function assertLeft(tx: Tx, batchId: string, qty: number) {
  const b = tx
    .select({ left: t.batches.qtyOnHand, no: t.batches.batchNo, name: t.products.name })
    .from(t.batches)
    .innerJoin(t.products, eq(t.products.id, t.batches.productId))
    .where(eq(t.batches.id, batchId))
    .get();
  if (!b) throw new UserError("Batch not found");
  if (b.left < qty) throw new UserError(`${b.name}, batch ${b.no}: only ${b.left} left, because some of it is already sold, returned or taken off the shelf. Change that first.`);
}

/** A written-off batch that has stock again is a live batch. Stopped batches stay stopped. */
export function reviveBatches(tx: Tx, batchIds: string[]) {
  if (!batchIds.length) return;
  tx.update(t.batches)
    .set({ status: "ok" })
    .where(and(inArray(t.batches.id, batchIds), eq(t.batches.status, "written_off"), gt(t.batches.qtyOnHand, 0)))
    .run();
}
