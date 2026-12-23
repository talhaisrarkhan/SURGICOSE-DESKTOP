/**
 * Report maths (brief §6.10), pure so it can be tested without a database.
 *
 *   Sold for   = bill lines before tax, minus their discount share, minus returns (refund before tax)
 *   Bought for = unit cost × qty sold, minus unit cost × qty returned
 *   Lost       = cost of stock taken off the shelf (damaged, lost, expired, counted short)
 *   Profit     = Sold for − Bought for − Lost − Expenses
 *
 * Returns count in the period in which they happened (the day the money or credit went back).
 */
import { addDays, daysBetween, formatDate, type IsoDay } from "./dates";
import { formatRs, type Paisa } from "./money";

/* ------------------------------------------------------------- periods */

export type PeriodKind = "daily" | "7" | "30" | "90" | "custom";
export const PERIODS: [PeriodKind, string][] = [
  ["daily", "Today"],
  ["7", "7 days"],
  ["30", "30 days"],
  ["90", "90 days"],
  ["custom", "Choose dates"],
];
export type Period = { kind: PeriodKind; from: IsoDay; to: IsoDay; days: number };

/** The period ending on `end` (never after today) and the one just before it. */
export function periodOf(kind: PeriodKind, end: IsoDay, today: IsoDay, start?: IsoDay): { now: Period; prev: Period } {
  const to = end > today ? today : end;
  const days = kind === "custom" ? daysBetween(start && start < to ? start : to, to) + 1 : kind === "daily" ? 1 : Number(kind);
  const from = addDays(to, -(days - 1));
  return { now: { kind, from, to, days }, prev: { kind, from: addDays(from, -days), to: addDays(from, -1), days } };
}

export function periodText(p: Pick<Period, "from" | "to">): string {
  return p.from === p.to ? formatDate(p.from) : `${formatDate(p.from)} to ${formatDate(p.to)}`;
}

/* ---------------------------------------------------------------- input */

export type SoldLine = {
  saleId: string;
  invoiceNo: string;
  date: IsoDay;
  customerId: string;
  customer: string;
  customerType: "hospital" | "pharmacy" | "person" | "walkin";
  location: string;
  method: "cash" | "jazzcash" | "bank" | "credit";
  productId: string;
  product: string;
  unit: string;
  category: string;
  qty: number;
  unitPrice: Paisa;
  unitCost: Paisa;
  lineDiscount: Paisa;
  lineTax: Paisa;
};

export type ReturnedLine = Omit<SoldLine, "unitPrice" | "lineDiscount" | "lineTax"> & {
  returnDate: IsoDay;
  /** Refund for these units before tax. */
  refundNet: Paisa;
  /** Came back damaged and was written off; unitCost is then 0 (no cost taken back). */
  damaged: boolean;
};

export type SaleHead = { saleId: string; invoiceNo: string; date: IsoDay; customer: string; total: Paisa; paidAtSale: Paisa; method: SoldLine["method"] };
export type MoneyRow = { date: IsoDay; kind: "Bill paid" | "Payment received" | "Refund" | "Paid wholesaler" | "Wholesaler refund" | "Expense"; who: string; method: string; amountIn: Paisa; amountOut: Paisa; note: string };

export type ReportInput = {
  lines: SoldLine[];
  returns: ReturnedLine[];
  sales: SaleHead[];
  expenses: { date: IsoDay; title: string; amount: Paisa; method: string }[];
  paymentsIn: { date: IsoDay; customer: string; amount: Paisa; taxDeducted: Paisa; method: string; note: string }[];
  paymentsOut: { date: IsoDay; supplier: string; amount: Paisa; method: string; note: string }[];
  refunds: { date: IsoDay; customer: string; invoiceNo: string; amount: Paisa; method: string }[];
  /** Money wholesalers paid back to you (after a return or an advance). */
  supplierRefunds: { date: IsoDay; supplier: string; amount: Paisa; method: string; note: string }[];
  /** Stock taken off the shelf by hand: damaged, lost, expired or counted short. */
  lost: { date: IsoDay; product: string; qty: number; cost: Paisa; why: string }[];
};

/* --------------------------------------------------------------- output */

export type ItemRow = { productId: string; product: string; unit: string; category: string; qty: number; boughtFor: Paisa; soldFor: Paisa; profit: Paisa; belowCost: boolean };
export type CustomerRow = { customerId: string; customer: string; customerType: string; location: string; bills: number; soldFor: Paisa; profit: Paisa };
export type BillRow = { saleId: string; invoiceNo: string; date: IsoDay; customer: string; amount: Paisa; soldFor: Paisa; profit: Paisa; credit: Paisa };
export type Breakdown = { label: string; value: Paisa }[];

export type Summary = {
  soldFor: Paisa;
  boughtFor: Paisa;
  lost: Paisa;
  expenses: Paisa;
  profit: Paisa;
  bills: number;
  /** Cash in: paid at the counter + payments from customers (tax deducted is not cash) + wholesaler refunds. */
  moneyReceived: Paisa;
  /** Unpaid part of the bills in the period. */
  newCredit: Paisa;
  /** Payments from customers, including tax they deducted (what cleared credit). */
  collected: Paisa;
  moneyOut: Paisa;
};

const lineNet = (l: SoldLine) => l.qty * l.unitPrice - l.lineDiscount;

function add<K>(m: Map<K, number>, k: K, v: number) {
  m.set(k, (m.get(k) ?? 0) + v);
}

export function summarize(r: ReportInput): Summary {
  const sold = r.lines.reduce((s, l) => s + lineNet(l), 0) - r.returns.reduce((s, x) => s + x.refundNet, 0);
  const bought = r.lines.reduce((s, l) => s + l.qty * l.unitCost, 0) - r.returns.reduce((s, x) => s + x.qty * x.unitCost, 0);
  const expenses = r.expenses.reduce((s, e) => s + e.amount, 0);
  const lost = r.lost.reduce((s, x) => s + x.qty * x.cost, 0);
  const paidAtSale = r.sales.reduce((s, x) => s + x.paidAtSale, 0);
  const paidIn = r.paymentsIn.reduce((s, p) => s + p.amount, 0) + r.supplierRefunds.reduce((s, p) => s + p.amount, 0);
  return {
    soldFor: sold,
    boughtFor: bought,
    lost,
    expenses,
    profit: sold - bought - lost - expenses,
    bills: r.sales.length,
    moneyReceived: paidAtSale + paidIn,
    newCredit: r.sales.reduce((s, x) => s + (x.total - x.paidAtSale), 0),
    collected: r.paymentsIn.reduce((s, p) => s + p.amount + p.taxDeducted, 0),
    moneyOut: expenses + r.refunds.reduce((s, x) => s + x.amount, 0) + r.paymentsOut.reduce((s, p) => s + p.amount, 0),
  };
}

export function itemRows(r: ReportInput): ItemRow[] {
  const m = new Map<string, ItemRow>();
  const row = (l: Pick<SoldLine, "productId" | "product" | "unit" | "category">) =>
    m.get(l.productId) ?? m.set(l.productId, { productId: l.productId, product: l.product, unit: l.unit, category: l.category, qty: 0, boughtFor: 0, soldFor: 0, profit: 0, belowCost: false }).get(l.productId)!;
  for (const l of r.lines) {
    const it = row(l);
    it.qty += l.qty;
    it.soldFor += lineNet(l);
    it.boughtFor += l.qty * l.unitCost;
    if (l.qty * l.unitPrice - l.lineDiscount < l.qty * l.unitCost) it.belowCost = true;
  }
  for (const x of r.returns) {
    const it = row(x);
    it.qty -= x.qty;
    it.soldFor -= x.refundNet;
    it.boughtFor -= x.qty * x.unitCost;
  }
  for (const it of m.values()) it.profit = it.soldFor - it.boughtFor;
  return [...m.values()].filter((i) => i.qty || i.soldFor || i.boughtFor).sort((a, b) => b.profit - a.profit || b.soldFor - a.soldFor);
}

export function customerRows(r: ReportInput): CustomerRow[] {
  const m = new Map<string, CustomerRow>();
  const bills = new Map<string, Set<string>>();
  const row = (l: Pick<SoldLine, "customerId" | "customer" | "customerType" | "location">) =>
    m.get(l.customerId) ??
    m.set(l.customerId, { customerId: l.customerId, customer: l.customer, customerType: l.customerType, location: l.location, bills: 0, soldFor: 0, profit: 0 }).get(l.customerId)!;
  for (const l of r.lines) {
    const c = row(l);
    c.soldFor += lineNet(l);
    c.profit += lineNet(l) - l.qty * l.unitCost;
    bills.set(l.customerId, (bills.get(l.customerId) ?? new Set()).add(l.saleId));
  }
  for (const x of r.returns) {
    const c = row(x);
    c.soldFor -= x.refundNet;
    c.profit -= x.refundNet - x.qty * x.unitCost;
  }
  for (const c of m.values()) c.bills = bills.get(c.customerId)?.size ?? 0;
  return [...m.values()].sort((a, b) => b.soldFor - a.soldFor);
}

export function billRows(r: ReportInput): BillRow[] {
  const m = new Map<string, BillRow>(
    r.sales.map((s) => [s.saleId, { saleId: s.saleId, invoiceNo: s.invoiceNo, date: s.date, customer: s.customer, amount: s.total, soldFor: 0, profit: 0, credit: s.total - s.paidAtSale }]),
  );
  for (const l of r.lines) {
    const b = m.get(l.saleId);
    if (!b) continue;
    b.soldFor += lineNet(l);
    b.profit += lineNet(l) - l.qty * l.unitCost;
  }
  for (const x of r.returns) {
    const b = m.get(x.saleId);
    if (!b) continue;
    b.soldFor -= x.refundNet;
    b.profit -= x.refundNet - x.qty * x.unitCost;
  }
  return [...m.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.invoiceNo.localeCompare(a.invoiceNo, "en", { numeric: true })));
}

const TYPE: Record<string, string> = { hospital: "Hospitals", pharmacy: "Pharmacies", person: "People", walkin: "Walk-in" };
const METHOD: Record<string, string> = { cash: "Cash", jazzcash: "JazzCash", bank: "Bank", credit: "Credit" };

/** Who buys, where they are, what they buy, how they pay (Sold for). */
export function breakdowns(r: ReportInput): { who: Breakdown; where: Breakdown; what: Breakdown; how: Breakdown } {
  const maps = { who: new Map<string, number>(), where: new Map<string, number>(), what: new Map<string, number>(), how: new Map<string, number>() };
  const put = (l: Pick<SoldLine, "customerType" | "location" | "category" | "method">, v: number) => {
    add(maps.who, TYPE[l.customerType] ?? l.customerType, v);
    add(maps.where, l.location.trim() || "Not given", v);
    add(maps.what, l.category, v);
    add(maps.how, METHOD[l.method] ?? l.method, v);
  };
  for (const l of r.lines) put(l, lineNet(l));
  for (const x of r.returns) put(x, -x.refundNet);
  const out = (m: Map<string, number>) =>
    [...m.entries()]
      .map(([label, value]) => ({ label, value }))
      .filter((x) => x.value !== 0)
      .sort((a, b) => b.value - a.value);
  return { who: out(maps.who), where: out(maps.where), what: out(maps.what), how: out(maps.how) };
}

export type PayMethod = SoldLine["method"];
/** Chart series for "how they paid", in a fixed, colour-blind-safe order (CSS --s1…--s4). */
export const METHOD_SERIES: { key: PayMethod; label: string; color: string }[] = [
  { key: "cash", label: "Cash", color: "var(--s1)" },
  { key: "jazzcash", label: "JazzCash", color: "var(--s2)" },
  { key: "bank", label: "Bank", color: "var(--s3)" },
  { key: "credit", label: "Credit", color: "var(--s4)" },
];
export type DayPoint = { day: IsoDay; value: Paisa; bills: number; byMethod: Record<PayMethod, Paisa> };

/** Sold for on each day from `from` to `to` (zero days included), split by how the bill was paid. */
export function dailySeries(r: ReportInput, from: IsoDay, to: IsoDay): DayPoint[] {
  const v = new Map<string, number>();
  const n = new Map<string, Set<string>>();
  const by = new Map<string, Record<PayMethod, number>>();
  const bucket = (d: string) => by.get(d) ?? by.set(d, { cash: 0, jazzcash: 0, bank: 0, credit: 0 }).get(d)!;
  for (const l of r.lines) {
    add(v, l.date, lineNet(l));
    bucket(l.date)[l.method] += lineNet(l);
    n.set(l.date, (n.get(l.date) ?? new Set()).add(l.saleId));
  }
  for (const x of r.returns) {
    add(v, x.returnDate, -x.refundNet);
    bucket(x.returnDate)[x.method] -= x.refundNet;
  }
  const days = daysBetween(from, to) + 1;
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(from, i);
    return { day, value: v.get(day) ?? 0, bills: n.get(day)?.size ?? 0, byMethod: by.get(day) ?? { cash: 0, jazzcash: 0, bank: 0, credit: 0 } };
  });
}

/** Every money-in and money-out entry, oldest first. */
export function moneyRows(r: ReportInput): MoneyRow[] {
  const rows: MoneyRow[] = [
    ...r.sales.filter((s) => s.paidAtSale > 0).map((s) => ({ date: s.date, kind: "Bill paid" as const, who: `${s.customer}, ${s.invoiceNo}`, method: METHOD[s.method === "credit" ? "cash" : s.method], amountIn: s.paidAtSale, amountOut: 0, note: s.method === "credit" ? "Advance on a credit bill" : "" })),
    ...r.paymentsIn.map((p) => ({ date: p.date, kind: "Payment received" as const, who: p.customer, method: METHOD[p.method], amountIn: p.amount, amountOut: 0, note: [p.taxDeducted ? `Income tax deducted ${formatRs(p.taxDeducted)}` : "", p.note].filter(Boolean).join(". ") })),
    ...r.refunds.map((x) => ({ date: x.date, kind: "Refund" as const, who: `${x.customer}, ${x.invoiceNo}`, method: METHOD[x.method] ?? x.method, amountIn: 0, amountOut: x.amount, note: "Cash given back on a return" })),
    ...r.supplierRefunds.map((p) => ({ date: p.date, kind: "Wholesaler refund" as const, who: p.supplier, method: METHOD[p.method], amountIn: p.amount, amountOut: 0, note: p.note || "Paid back to you" })),
    ...r.paymentsOut.map((p) => ({ date: p.date, kind: "Paid wholesaler" as const, who: p.supplier, method: METHOD[p.method], amountIn: 0, amountOut: p.amount, note: p.note })),
    ...r.expenses.map((e) => ({ date: e.date, kind: "Expense" as const, who: e.title, method: METHOD[e.method], amountIn: 0, amountOut: e.amount, note: "" })),
  ];
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/* ----------------------------------------------------------- what to do */

export type Advice = { tone: "bad" | "warn" | "ok"; title: string; detail: string; href?: string };

export type AdviceContext = {
  now: Summary;
  prev: Summary;
  prevText: string;
  items: ItemRow[];
  customers: CustomerRow[];
  /** Biggest late payer today. */
  latePayer: { id: string; name: string; pastDue: Paisa } | null;
  /** High-demand items that are below their minimum stock. */
  hotLow: string[];
  expired: number;
  expiring: number;
};

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Up to `max` things to act on, most serious first (brief §6.10 "What to do"). */
export function whatToDo(c: AdviceContext, max = 3): Advice[] {
  const out: Advice[] = [];
  if (c.now.soldFor > 0 || c.now.expenses > 0) {
    if (c.now.profit < 0) out.push({ tone: "bad", title: "You spent more than you earned", detail: `Loss of ${formatRs(-c.now.profit)}. Check expenses and items sold below cost.` });
  }
  if (c.prev.soldFor > 0) {
    const change = (c.now.soldFor - c.prev.soldFor) / c.prev.soldFor;
    if (change <= -0.05) out.push({ tone: "warn", title: `Sales are down ${pct(-change)} on ${c.prevText}`, detail: "Call regular customers who have not ordered.", href: "/customers" });
  }
  const below = c.items.filter((i) => i.belowCost);
  if (below.length)
    out.push({ tone: "warn", title: `${below.length} item${below.length === 1 ? " was" : "s were"} sold below cost`, detail: below.slice(0, 3).map((i) => i.product).join(", ") });
  const named = c.customers.filter((x) => x.customerType !== "walkin");
  const top = named[0];
  if (top && c.now.soldFor > 0 && top.soldFor / c.now.soldFor > 0.25)
    out.push({ tone: "warn", title: `${top.customer} is ${pct(top.soldFor / c.now.soldFor)} of your sales`, detail: "Relying on one customer is risky. Find more buyers.", href: `/customers/${top.customerId}` });
  if (c.latePayer && c.latePayer.pastDue > 0)
    out.push({ tone: "bad", title: `Collect from ${c.latePayer.name}`, detail: `${formatRs(c.latePayer.pastDue)} is past due.`, href: `/customers/${c.latePayer.id}` });
  if (c.now.newCredit > 0 && c.now.newCredit > c.now.collected * 1.2)
    out.push({ tone: "warn", title: "Credit is growing faster than you collect", detail: `New credit ${formatRs(c.now.newCredit)}, collected ${formatRs(c.now.collected)}.`, href: "/customers" });
  if (c.hotLow.length)
    out.push({ tone: "warn", title: `${c.hotLow.length} fast-selling item${c.hotLow.length === 1 ? " is" : "s are"} low on stock`, detail: c.hotLow.slice(0, 3).join(", "), href: "/inventory?tab=order" });
  if (c.expired + c.expiring)
    out.push({
      tone: c.expired ? "bad" : "warn",
      title: c.expired ? `${c.expired} expired batch${c.expired === 1 ? "" : "es"} on the shelf` : `${c.expiring} batch${c.expiring === 1 ? "" : "es"} expiring within 90 days`,
      detail: c.expired ? "Write them off so they are not counted as stock." : "Sell these first or return them to the wholesaler.",
      href: c.expired ? "/inventory?tab=batches&show=expired" : "/inventory?tab=batches&show=soon",
    });
  const rank = { bad: 0, warn: 1, ok: 2 };
  return out
    .map((a, i) => ({ a, i }))
    .sort((x, y) => rank[x.a.tone] - rank[y.a.tone] || x.i - y.i)
    .slice(0, max)
    .map((x) => x.a);
}

/* ------------------------------------------------------------- WhatsApp */

export function whatsappReport(v: { business: string; period: string; s: Summary; items: ItemRow[]; creditGiven: Paisa; creditBack: Paisa; creditToCollect: Paisa }): string {
  const { s } = v;
  const lines = [
    `*${v.business}*`,
    v.period,
    "",
    `Sold for: ${formatRs(s.soldFor)}`,
    `Bought for: ${formatRs(s.boughtFor)}`,
    ...(s.lost ? [`Damaged or lost: ${formatRs(s.lost)}`] : []),
    `Expenses: ${formatRs(s.expenses)}`,
    `${s.profit < 0 ? "Loss" : "Profit"}: ${formatRs(Math.abs(s.profit))}`,
  ];
  const top = v.items.slice(0, 8);
  if (top.length) lines.push("", "*Items*", ...top.map((i) => `${i.product}: ${i.qty} ${i.unit}, profit ${formatRs(i.profit)}`));
  lines.push("", `Money received: ${formatRs(s.moneyReceived)}`, `Money out: ${formatRs(s.moneyOut)}`, "", "*Credit*", `Sold on credit: ${formatRs(v.creditGiven)}`, `Paid back: ${formatRs(v.creditBack)}`, `Owed to you now: ${formatRs(v.creditToCollect)}`);
  return lines.join("\n");
}

/* ------------------------------------------------------- the whole report */

/** Everything the Reports page, the WhatsApp text, the print and the Excel file show. */
export type Report = {
  business: string;
  asOf: IsoDay;
  period: Period;
  prev: Period;
  periodText: string;
  prevText: string;
  summary: Summary;
  prevSummary: Summary;
  items: ItemRow[];
  customers: (CustomerRow & { owesNow: Paisa })[];
  bills: BillRow[];
  breakdowns: { who: Breakdown; where: Breakdown; what: Breakdown; how: Breakdown };
  series: DayPoint[];
  money: MoneyRow[];
  lines: SoldLine[];
  returns: ReturnedLine[];
  credit: { id: string; name: string; type: string; location: string; balance: Paisa; pastDue: Paisa; ageing: { d0to30: Paisa; d31to60: Paisa; over60: Paisa }; given: Paisa; back: Paisa }[];
  /** In the period: sold on credit, and paid back (payments, tax deducted, returned items). */
  creditGiven: Paisa;
  creditBack: Paisa;
  creditToCollect: Paisa;
  openingCash: Paisa;
  cashNow: Paisa;
  advice: Advice[];
};
