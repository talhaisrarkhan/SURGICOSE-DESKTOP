/**
 * Pure stock rules (no database). Shared by server queries, the POS and tests.
 */
import { daysBetween, isExpired, type IsoDay } from "./dates";

export type BatchStatus = "ok" | "stopped" | "written_off";

export type BatchLite = {
  id: string;
  productId: string;
  batchNo: string;
  mfgDate: IsoDay | null;
  expiryDate: IsoDay | null;
  qtyOnHand: number;
  cost: number;
  status: BatchStatus;
  /** Date, or the ISO text SQLite stores. */
  createdAt?: Date | string;
};

export const NOT_RECORDED = "Not recorded";
/** A batch is "expiring" when it expires within this many days. */
export const EXPIRING_DAYS = 90;

/** Can be sold today: status ok, stock left, not expired (expiry > today). */
export const isSellable = (b: BatchLite, today: IsoDay): boolean => b.status === "ok" && b.qtyOnHand > 0 && !isExpired(b.expiryDate, today);

const timeOf = (d: Date | string | undefined): number => (d === undefined ? 0 : typeof d === "string" ? Date.parse(d) || 0 : d.getTime());

/** FEFO order: earliest expiry first, batches without expiry last, then oldest batch first. */
export function fefoCompare(a: BatchLite, b: BatchLite): number {
  if (a.expiryDate !== b.expiryDate) {
    if (a.expiryDate === null) return 1;
    if (b.expiryDate === null) return -1;
    return a.expiryDate < b.expiryDate ? -1 : 1;
  }
  const ta = timeOf(a.createdAt);
  const tb = timeOf(b.createdAt);
  return ta - tb || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export const sellableFefo = (batches: BatchLite[], today: IsoDay): BatchLite[] => batches.filter((b) => isSellable(b, today)).sort(fefoCompare);

export type ExpiryState = "none" | "expired" | "expiring" | "later";

export function expiryState(expiry: IsoDay | null, today: IsoDay): ExpiryState {
  if (!expiry) return "none";
  const d = daysBetween(today, expiry);
  if (d <= 0) return "expired";
  if (d <= EXPIRING_DAYS) return "expiring";
  return "later";
}

/** Share of shelf life left, 0–100, or null when either date is unknown. */
export function lifeLeftPct(b: Pick<BatchLite, "mfgDate" | "expiryDate">, today: IsoDay): number | null {
  if (!b.expiryDate || !b.mfgDate) return null;
  const total = daysBetween(b.mfgDate, b.expiryDate);
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((daysBetween(today, b.expiryDate) / total) * 100)));
}

export type ProductStock = {
  inStock: number;
  /** Sellable batches, FEFO order. */
  sellable: BatchLite[];
  /** Earliest expiry among sellable batches that have one. */
  nextExpiry: BatchLite | null;
  /** "L4521A", "3 batches", "Not recorded" or "-" for the inventory list. */
  batchLabel: string;
};

export function summarizeProduct(batches: BatchLite[], today: IsoDay): ProductStock {
  const sellable = sellableFefo(batches, today);
  const nos = [...new Set(sellable.map((b) => b.batchNo))];
  return {
    inStock: sellable.reduce((t, b) => t + b.qtyOnHand, 0),
    sellable,
    nextExpiry: sellable.find((b) => b.expiryDate) ?? null,
    batchLabel: nos.length > 1 ? `${nos.length} batches` : (nos[0] ?? "-"),
  };
}

/** About how many days the stock lasts at the last 30 days' pace; null if nothing sold. */
export function daysOfStock(inStock: number, soldIn30Days: number): number | null {
  if (soldIn30Days <= 0) return null;
  return Math.floor(inStock / (soldIn30Days / 30));
}

/** Units offered in the product form, in this order (brief §6.5). */
export const UNITS: [string, string][] = [
  ["pc", "Piece (pc)"],
  ["box", "Box"],
  ["pkt", "Packet (pkt)"],
  ["dozen", "Dozen"],
  ["pair", "Pair"],
  ["roll", "Roll"],
  ["bottle", "Bottle"],
  ["set", "Set"],
  ["strip", "Strip"],
  ["tube", "Tube"],
  ["vial", "Vial"],
  ["ampoule", "Ampoule"],
  ["bag", "Bag"],
  ["kit", "Kit"],
  ["carton", "Carton"],
  ["meter", "Meter"],
];
export const OTHER_UNIT = "__other";

/** The unit dropdown: standard units, then custom units already in use, then "Other (type it)". */
export function unitOptions(inUse: string[], current?: string): [string, string][] {
  const known = new Set(UNITS.map((u) => u[0]));
  const extra = [...new Set([...inUse, ...(current && current !== OTHER_UNIT ? [current] : [])])].filter((u) => u && !known.has(u)).sort();
  return [...UNITS, ...extra.map((u): [string, string] => [u, u]), [OTHER_UNIT, "Other (type it)"]];
}

/** What each stock move is called in the stock ledger (brief §6.5). */
export const LEDGER_LABEL = {
  opening: "Opening stock",
  purchase: "Received",
  sale: "Sold",
  return: "Customer return",
  supplier_return: "Returned to wholesaler",
  write_off: "Written off",
  adjustment: "Adjustment",
} as const;
