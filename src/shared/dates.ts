/**
 * Date helpers. Business dates are 'YYYY-MM-DD' strings in Asia/Karachi.
 * "Today" is always today in Karachi, never UTC.
 */
export const BUSINESS_TZ = "Asia/Karachi";

export type IsoDay = string; // 'YYYY-MM-DD'

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** The calendar day in Karachi for an instant (default: now). */
export function karachiDay(at: Date = new Date()): IsoDay {
  return dayFmt.format(at); // en-CA formats as YYYY-MM-DD
}

export const today = (): IsoDay => karachiDay();

export function isIsoDay(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

const toUtc = (s: IsoDay) => {
  const [y, m, d] = s.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
};

/** Adds whole days to a calendar day. */
export function addDays(s: IsoDay, n: number): IsoDay {
  return new Date(toUtc(s) + n * 864e5).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (b − a). */
export const daysBetween = (a: IsoDay, b: IsoDay): number => Math.round((toUtc(b) - toUtc(a)) / 864e5);

/** Days from today until `s` (negative if in the past). */
export const daysFromToday = (s: IsoDay, now: IsoDay = today()): number => daysBetween(now, s);

/** "13 Dec 2026". */
export function formatDate(s: IsoDay | null | undefined): string {
  if (!s) return "";
  return `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;
}

/** "13/12/2026" for typed date boxes. */
export const formatDmy = (s: IsoDay): string => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

/** Parses "13/12/2026", "13-12-26", "13.12.2026" into 'YYYY-MM-DD', or null. */
export function parseDmy(t: string): IsoDay | null {
  const m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2}|\d{4})$/.exec(t.trim());
  if (!m) return null;
  const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
  const s = `${y}-${String(+m[2]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
  return isIsoDay(s) ? s : null;
}

/** An expiry date is "expired" on that day and after: sellable only while expiry > today. */
export const isExpired = (expiry: IsoDay | null, now: IsoDay = today()): boolean => expiry !== null && expiry <= now;

const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: BUSINESS_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });

/** Karachi wall-clock parts of an instant. */
export function karachiParts(at: Date = new Date()) {
  const p = Object.fromEntries(timeFmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { y: p.year, m: p.month, d: p.day, hh: p.hour, mm: p.minute, ss: p.second };
}

/** "13 Dec 2026, 10:32" in Karachi time, from an ISO instant. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const p = karachiParts(new Date(iso));
  return `${formatDate(`${p.y}-${p.m}-${p.d}`)}, ${p.hh}:${p.mm}`;
}
