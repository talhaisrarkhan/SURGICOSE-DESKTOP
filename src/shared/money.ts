/**
 * Money helpers. All amounts are integer paisa (1 rupee = 100 paisa).
 * Never use floats for stored money: parse user text with `parseRupees`.
 */

export type Paisa = number;

function assertInt(p: number, what = "amount"): void {
  if (!Number.isSafeInteger(p)) throw new Error(`${what} must be a whole number of paisa, got ${p}`);
}

/**
 * Parses rupees typed by a person ("1,250", "20.5", "Rs 99.99") into paisa without float maths.
 * Returns null for anything that isn't a plain amount, or that has more than 2 decimal places.
 */
export function parseRupees(input: string | number): Paisa | null {
  const s = String(input).trim().replace(/^rs\.?\s*/i, "").replace(/,/g, "");
  const m = /^(-)?(\d{0,13})(?:\.(\d{0,2}))?$/.exec(s);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) return null;
  const whole = Number(m[2] || "0");
  const frac = Number((m[3] ?? "").padEnd(2, "0"));
  const p = whole * 100 + frac;
  return m[1] && p !== 0 ? -p : p;
}

/** Rupees as a JS number (for display maths only, e.g. charts). */
export const toRupees = (p: Paisa): number => p / 100;

/** Converts a rupee value that is already a number (e.g. seed data 20.5) to paisa. */
export function rupeesToPaisa(r: number): Paisa {
  const p = parseRupees(r.toFixed(2));
  if (p === null) throw new Error(`Invalid rupee amount ${r}`);
  return p;
}

/**
 * Formats paisa for display: `Rs 12,345`, or `Rs 12,345.50` when there are paisa.
 * Negative values show as `-Rs 1,200`.
 */
export function formatRs(p: Paisa): string {
  assertInt(p);
  const neg = p < 0;
  const abs = Math.abs(p);
  const rupees = Math.floor(abs / 100);
  const paisa = abs % 100;
  const body = rupees.toLocaleString("en-US") + (paisa ? "." + String(paisa).padStart(2, "0") : "");
  return (neg ? "-" : "") + "Rs " + body;
}

/** Plain rupee text for an input box: 1250, 20.5 (no "Rs", no commas). */
export function paisaToInput(p: Paisa): string {
  assertInt(p);
  const neg = p < 0 ? "-" : "";
  const abs = Math.abs(p);
  const paisa = abs % 100;
  return neg + Math.floor(abs / 100) + (paisa ? "." + String(paisa).padStart(2, "0").replace(/0$/, "") : "");
}

/** Short form for tiles: Rs 1.16M, Rs 250k, else the full amount. */
export function formatRsShort(p: Paisa): string {
  const r = Math.abs(p) / 100;
  const sign = p < 0 ? "-" : "";
  if (r >= 1e6) return `${sign}Rs ${(r / 1e6).toFixed(2)}M`;
  if (r >= 1e5) return `${sign}Rs ${Math.round(r / 1e3)}k`;
  return formatRs(Math.round(p / 100) * 100);
}

/** Sale price estimate when none is set yet: cost + 15%. */
export const DEFAULT_MARKUP_PCT = 15;

/**
 * cost + pct%, rounded to whole rupees. Used for default sale prices
 * (e.g. cost + 15%). Integer maths only.
 */
export function markupToWholeRupee(costPaisa: Paisa, pct: number): Paisa {
  assertInt(costPaisa, "cost");
  const raw = costPaisa * (100 + pct); // paisa * 100
  return Math.round(raw / 10000) * 100;
}

/** amount × basis points / 10000, rounded half-up to the paisa. 1800 bp = 18%. */
export function percentOf(p: Paisa, bp: number): Paisa {
  assertInt(p);
  return Math.round((p * bp) / 10000);
}

/**
 * Splits `total` across `weights` in proportion, in whole paisa, so the parts always sum
 * exactly to `total` (largest-remainder method). Used to spread a bill discount over lines.
 */
export function allocate(total: Paisa, weights: number[]): Paisa[] {
  assertInt(total);
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) return [];
  if (sum === 0) return weights.map((_, i) => (i === 0 ? total : 0));
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map((x) => Math.floor(x));
  let rest = total - parts.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => [x - Math.floor(x), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) parts[order[k][1]]++;
  return parts;
}
