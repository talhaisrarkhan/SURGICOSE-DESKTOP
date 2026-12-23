/**
 * Pure bill maths and batch picking (no database). Used by the sale service, the POS
 * preview and the unit tests, so the screen and the saved bill always agree.
 */
import type { IsoDay } from "./dates";
import { allocate, percentOf, type Paisa } from "./money";
import { fefoCompare, isSellable, type BatchLite } from "./stock";

export type CustomerType = "hospital" | "pharmacy" | "person" | "walkin";

/** Hospitals pay the hospital price; pharmacies, people and walk-in customers pay the pharmacy price (brief §5). */
export function priceFor(p: { hospitalPrice: Paisa; pharmacyPrice: Paisa }, type: CustomerType): Paisa {
  return type === "hospital" ? p.hospitalPrice : p.pharmacyPrice;
}

export type Pick = { batch: BatchLite; qty: number };

/**
 * Chooses the batches for `qty` units: the pinned batch only, or FEFO across sellable
 * batches. `taken` holds units already given to earlier lines of the same bill; `own` holds
 * units the bill being edited already has (they stay available to it, even if the batch has
 * expired or was stopped since).
 * Returns the picks and how many units could not be covered.
 */
export function pickBatches(
  batches: BatchLite[],
  qty: number,
  today: IsoDay,
  opts: { pinnedBatchId?: string | null; taken?: Map<string, number>; own?: Map<string, number> } = {},
): { picks: Pick[]; short: number } {
  const taken = opts.taken ?? new Map<string, number>();
  const left = (b: BatchLite) => (isSellable(b, today) ? b.qtyOnHand : 0) + (opts.own?.get(b.id) ?? 0) - (taken.get(b.id) ?? 0);
  const pool = (opts.pinnedBatchId ? batches.filter((b) => b.id === opts.pinnedBatchId) : batches)
    .filter((b) => left(b) > 0)
    .sort(fefoCompare);
  const picks: Pick[] = [];
  let need = qty;
  for (const b of pool) {
    if (need <= 0) break;
    const n = Math.min(need, left(b));
    picks.push({ batch: b, qty: n });
    taken.set(b.id, (taken.get(b.id) ?? 0) + n);
    need -= n;
  }
  return { picks, short: need };
}

export type Totals = {
  subtotal: Paisa;
  discount: Paisa;
  tax: Paisa;
  total: Paisa;
  /** Per line, in the same order as the input: its share of the discount and of the tax. */
  lineDiscounts: Paisa[];
  lineTaxes: Paisa[];
};

/**
 * Bill totals. The discount is spread over lines by amount; tax (if on) is charged on
 * the amount after discount and spread the same way. Every split sums exactly.
 */
export function billTotals(lineAmounts: Paisa[], discount: Paisa, taxBp: number | null): Totals {
  const subtotal = lineAmounts.reduce((a, b) => a + b, 0);
  if (discount < 0 || discount > subtotal) throw new RangeError("Discount must be between 0 and the subtotal");
  const lineDiscounts = allocate(discount, lineAmounts);
  const nets = lineAmounts.map((a, i) => a - lineDiscounts[i]);
  const tax = taxBp ? percentOf(subtotal - discount, taxBp) : 0;
  const lineTaxes = tax ? allocate(tax, nets) : nets.map(() => 0);
  return { subtotal, discount, tax, total: subtotal - discount + tax, lineDiscounts, lineTaxes };
}

/**
 * The refund for returning `qty` more units of a line that sold `soldQty`, when
 * `returnedBefore` were already returned. Telescoping rounding: returning every unit,
 * in any number of steps, refunds exactly `lineValue`.
 */
export function refundShare(lineValue: Paisa, soldQty: number, returnedBefore: number, qty: number): Paisa {
  if (qty <= 0 || returnedBefore + qty > soldQty) throw new RangeError("Return quantity out of range");
  const upTo = (n: number) => Math.round((lineValue * n) / soldQty);
  return upTo(returnedBefore + qty) - upTo(returnedBefore);
}

/** The text a scanner sends for a batch label: "SKU/BATCHNO". */
export function parseScan(text: string): { sku: string; batchNo: string } | null {
  const i = text.indexOf("/");
  if (i <= 0 || i === text.length - 1) return null;
  return { sku: text.slice(0, i).trim(), batchNo: text.slice(i + 1).trim() };
}
