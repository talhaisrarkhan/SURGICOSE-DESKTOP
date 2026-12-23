/**
 * The Excel report (brief §6.10): 7 sheets, each with a title row, a period row, a bold
 * coloured header, frozen header rows, auto-filter, SUM formulas in the total row,
 * "Rs #,##0" money, "d mmm yyyy" dates and A4 page setup.
 */
import ExcelJS from "exceljs";
import { formatDate, type IsoDay } from "@shared/dates";
import { type Report } from "@shared/report";
import type { CatalogItem, PriceListView, ProductRow, StatementRow } from "@shared/api";


const MONEY = '"Rs "#,##0';
const DATE = "d mmm yyyy";
const PCT = "0%";
const CRIMSON = "FFD81F3C";
const INK = "FF0A0A0A";

type ColType = "text" | "int" | "money" | "date" | "pct";
type Col = { header: string; width: number; type: ColType; total?: boolean };
type Cell = string | number | Date | null | { formula: string };

const rs = (paisa: number) => Math.round(paisa) / 100;
const day = (d: IsoDay) => new Date(`${d}T00:00:00Z`);
const colLetter = (i: number) => {
  let n = i + 1;
  let s = "";
  while (n) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

/**
 * Adds one sheet: title (row 1), period (row 2), header (row 3), data from row 4,
 * then a total row. `rowsFn` may return formulas that refer to row `r`.
 */
function addSheet(
  wb: ExcelJS.Workbook,
  name: string,
  title: string,
  period: string,
  cols: Col[],
  rows: ((r: number) => Cell[])[],
  opts: { totalLabel?: string; note?: string; totalExtra?: (first: number, last: number) => Record<number, string> } = {},
) {
  const ws = wb.addWorksheet(name, {
    views: [{ state: "frozen", ySplit: 3 }],
    pageSetup: { paperSize: 9 as ExcelJS.PaperSize, orientation: cols.length > 6 ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
    headerFooter: { oddFooter: `&L${title}&RPage &P of &N` },
  });
  ws.columns = cols.map((c) => ({ width: c.width }));

  ws.getCell("A1").value = title;
  ws.getCell("A1").font = { bold: true, size: 14, color: { argb: INK } };
  ws.getCell("A2").value = period;
  ws.getCell("A2").font = { color: { argb: "FF5C5C62" } };

  const head = ws.getRow(3);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CRIMSON } };
    cell.alignment = { vertical: "middle", horizontal: c.type === "text" || c.type === "date" ? "left" : "right", wrapText: true };
  });
  head.height = 20;

  const first = 4;
  rows.forEach((fn, k) => {
    const r = first + k;
    const values = fn(r);
    const row = ws.getRow(r);
    values.forEach((v, i) => {
      const cell = row.getCell(i + 1);
      cell.value = v as ExcelJS.CellValue;
      const t = cols[i]?.type;
      if (t === "money") cell.numFmt = MONEY;
      if (t === "date") cell.numFmt = DATE;
      if (t === "pct") cell.numFmt = PCT;
    });
  });
  const last = first + rows.length - 1;
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: Math.max(3, last), column: cols.length } };

  if (opts.totalLabel !== undefined) {
    const tr = ws.getRow(last + 1);
    tr.getCell(1).value = opts.totalLabel;
    const extra = opts.totalExtra?.(first, last) ?? {};
    cols.forEach((c, i) => {
      const cell = tr.getCell(i + 1);
      if (extra[i]) cell.value = { formula: extra[i] };
      else if (c.total) cell.value = { formula: rows.length ? `SUM(${colLetter(i)}${first}:${colLetter(i)}${last})` : "0" };
      if (c.type === "money") cell.numFmt = MONEY;
      if (c.type === "pct") cell.numFmt = PCT;
      cell.font = { bold: true };
      cell.border = { top: { style: "thin", color: { argb: INK } } };
    });
  }
  if (opts.note) {
    const nr = ws.getRow(last + (opts.totalLabel !== undefined ? 3 : 2));
    nr.getCell(1).value = opts.note;
    nr.getCell(1).font = { italic: true, color: { argb: "FF5C5C62" } };
  }
  ws.pageSetup.printTitlesRow = "3:3";
  return ws;
}

export function reportFilename(r: Report) {
  const dates = r.period.from === r.period.to ? formatDate(r.period.to) : `${formatDate(r.period.from)} to ${formatDate(r.period.to)}`;
  return `SURGICOZ report ${dates}.xlsx`;
}

export async function reportWorkbook(r: Report): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SURGICOZ";
  wb.created = new Date();
  const P = r.periodText;
  const T = (s: string) => `${r.business}: ${s}`;

  /* 1. Summary */
  const s = r.summary;
  const p = r.prevSummary;
  const sumRows: Cell[][] = [
    ["Sold for", rs(s.soldFor), rs(p.soldFor)],
    ["Bought for", rs(s.boughtFor), rs(p.boughtFor)],
    ["Damaged or lost", rs(s.lost), rs(p.lost)],
    ["Expenses", rs(s.expenses), rs(p.expenses)],
    // Profit row (row 8) is a formula: Sold for − Bought for − Damaged or lost − Expenses.
    ["Profit", { formula: "B4-B5-B6-B7" }, { formula: "C4-C5-C6-C7" }],
    ["Bills", s.bills, p.bills],
    ["Money received", rs(s.moneyReceived), rs(p.moneyReceived)],
    ["New credit given", rs(s.newCredit), rs(p.newCredit)],
    ["Collected from customers (incl. tax deducted)", rs(s.collected), rs(p.collected)],
    ["Money paid out", rs(s.moneyOut), rs(p.moneyOut)],
  ];
  const ws1 = addSheet(
    wb,
    "Summary",
    T("Summary"),
    `${P}. Previous: ${r.prev.from === r.prev.to ? formatDate(r.prev.from) : `${formatDate(r.prev.from)} to ${formatDate(r.prev.to)}`}`,
    [
      { header: "Measure", width: 44, type: "text" },
      { header: "This period", width: 18, type: "money" },
      { header: "Previous period", width: 18, type: "money" },
    ],
    sumRows.map((v) => () => v),
  );
  ws1.getCell("B9").numFmt = "0";
  ws1.getCell("C9").numFmt = "0";
  ws1.getRow(8).font = { bold: true };
  let at = 4 + sumRows.length + 1;
  const put = (label: string, v: Cell, fmt?: string, bold = false) => {
    ws1.getCell(`A${at}`).value = label;
    if (v !== null) ws1.getCell(`B${at}`).value = v as ExcelJS.CellValue;
    if (fmt) ws1.getCell(`B${at}`).numFmt = fmt;
    if (bold) ws1.getCell(`A${at}`).font = { bold: true };
    at++;
  };
  put("Cash position", null, undefined, true);
  put("Cash in hand before you started SURGICOZ", rs(r.openingCash), MONEY);
  put(`Cash and bank on ${formatDate(r.period.to)}`, rs(r.cashNow), MONEY);
  put("Total credit to collect today", rs(r.creditToCollect), MONEY);
  at++;
  put("What to do", null, undefined, true);
  if (!r.advice.length) put("All clear. Nothing urgent.", null);
  for (const a of r.advice) put(`${a.title}. ${a.detail}`, null);

  /* 2. Items */
  addSheet(
    wb,
    "Items",
    T("Items"),
    P,
    [
      { header: "Item", width: 40, type: "text" },
      { header: "Unit", width: 8, type: "text" },
      { header: "Qty", width: 8, type: "int", total: true },
      { header: "Bought at", width: 15, type: "money", total: true },
      { header: "Sold at", width: 15, type: "money", total: true },
      { header: "Profit each", width: 14, type: "money" },
      { header: "Profit", width: 15, type: "money", total: true },
      { header: "Profit %", width: 10, type: "pct" },
    ],
    r.items.map((i) => (row) => [
      i.product,
      i.unit,
      i.qty,
      rs(i.boughtFor),
      rs(i.soldFor),
      { formula: `IF(C${row}=0,0,G${row}/C${row})` },
      { formula: `E${row}-D${row}` },
      { formula: `IF(E${row}=0,0,G${row}/E${row})` },
    ]),
    { totalLabel: "Total", totalExtra: (_f, l) => ({ 7: `IF(E${l + 1}=0,0,G${l + 1}/E${l + 1})` }) },
  );

  /* 3. Customers */
  addSheet(
    wb,
    "Customers",
    T("Customers"),
    `${P}. Owes now is as of today.`,
    [
      { header: "Customer", width: 34, type: "text" },
      { header: "Type", width: 12, type: "text" },
      { header: "Location", width: 20, type: "text" },
      { header: "Bills", width: 8, type: "int", total: true },
      { header: "Sold for", width: 15, type: "money", total: true },
      { header: "Profit", width: 15, type: "money", total: true },
      { header: "Owes now", width: 15, type: "money", total: true },
    ],
    r.customers.map((c) => () => [c.customer, TYPE[c.customerType] ?? c.customerType, c.location, c.bills, rs(c.soldFor), rs(c.profit), rs(c.customerType === "walkin" ? 0 : c.owesNow)]),
    { totalLabel: "Total" },
  );

  /* 4. Demographics */
  const groups: [string, { label: string; value: number }[]][] = [
    ["Who buys", r.breakdowns.who],
    ["Where they are", r.breakdowns.where],
    ["What they buy", r.breakdowns.what],
    ["How they pay", r.breakdowns.how],
  ];
  const demo = groups.flatMap(([g, rows]) => rows.map((x) => ({ g, ...x })));
  addSheet(
    wb,
    "Demographics",
    T("Who buys, where, what and how"),
    `${P}. Sold for, by group. Each group adds up to the same total.`,
    [
      { header: "Group", width: 18, type: "text" },
      { header: "Name", width: 30, type: "text" },
      { header: "Sold for", width: 16, type: "money" },
      { header: "Share", width: 10, type: "pct" },
    ],
    demo.map((d) => (row) => [d.g, d.label, rs(d.value), { formula: `IF(SUMIF($A$4:$A$${3 + demo.length},A${row},$C$4:$C$${3 + demo.length})=0,0,C${row}/SUMIF($A$4:$A$${3 + demo.length},A${row},$C$4:$C$${3 + demo.length}))` }]),
    { totalLabel: "Total (one group)", totalExtra: (f, l) => ({ 2: `SUM(C${f}:C${l})/4` }) },
  );

  /* 5. Bills: every item on every bill (returns as negative rows on the day they happened) */
  type BillLine = { date: IsoDay; bill: string; customer: string; item: string; qty: number; cost: number; price: number; discount: number; total: number };
  const bl: BillLine[] = [
    ...r.lines.map((l) => ({ date: l.date, bill: l.invoiceNo, customer: l.customer, item: l.product, qty: l.qty, cost: l.unitCost, price: l.unitPrice, discount: l.lineDiscount, total: l.qty * l.unitPrice - l.lineDiscount })),
    ...r.returns.map((x) => ({ date: x.returnDate, bill: x.invoiceNo, customer: x.customer, item: `${x.damaged ? "Return, damaged" : "Return"}: ${x.product}`, qty: -x.qty, cost: x.unitCost, price: x.qty ? x.refundNet / x.qty : 0, discount: 0, total: -x.refundNet })),
  ].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.bill.localeCompare(b.bill, "en", { numeric: true })));
  addSheet(
    wb,
    "Bills",
    T("Every item on every bill"),
    `${P}. Amounts before sales tax.`,
    [
      { header: "Date", width: 13, type: "date" },
      { header: "Bill", width: 12, type: "text" },
      { header: "Customer", width: 28, type: "text" },
      { header: "Item", width: 36, type: "text" },
      { header: "Qty", width: 7, type: "int", total: true },
      { header: "Bought at", width: 12, type: "money" },
      { header: "Sold at", width: 12, type: "money" },
      { header: "Discount", width: 12, type: "money", total: true },
      { header: "Total", width: 14, type: "money", total: true },
      { header: "Profit", width: 14, type: "money", total: true },
    ],
    bl.map((b) => (row) => [day(b.date), b.bill, b.customer, b.item, b.qty, rs(b.cost), rs(b.price), rs(b.discount), rs(b.total), { formula: `I${row}-E${row}*F${row}` }]),
    { totalLabel: "Total" },
  );

  /* 6. Credit */
  addSheet(
    wb,
    "Credit",
    T("Credit"),
    `Owed on ${formatDate(r.asOf)}. Late = unpaid for more than 30 days.`,
    [
      { header: "Customer", width: 34, type: "text" },
      { header: "Type", width: 12, type: "text" },
      { header: "Location", width: 20, type: "text" },
      { header: "Owes now", width: 15, type: "money", total: true },
      { header: "Late", width: 15, type: "money", total: true },
      { header: "0–30 days", width: 14, type: "money", total: true },
      { header: "31–60 days", width: 14, type: "money", total: true },
      { header: "Over 60 days", width: 14, type: "money", total: true },
    ],
    r.credit
      .filter((c) => c.balance !== 0)
      .sort((a, b) => b.pastDue - a.pastDue || b.balance - a.balance)
      .map((c) => () => [c.name, TYPE[c.type] ?? c.type, c.location, rs(c.balance), rs(c.pastDue), rs(c.ageing.d0to30), rs(c.ageing.d31to60), rs(c.ageing.over60)]),
    { totalLabel: "Total" },
  );

  /* 7. Money */
  addSheet(
    wb,
    "Money",
    T("Money in and out"),
    P,
    [
      { header: "Date", width: 13, type: "date" },
      { header: "Entry", width: 18, type: "text" },
      { header: "Who", width: 34, type: "text" },
      { header: "Method", width: 11, type: "text" },
      { header: "Money in", width: 14, type: "money", total: true },
      { header: "Money out", width: 14, type: "money", total: true },
      { header: "Note", width: 36, type: "text" },
    ],
    r.money.map((m) => () => [day(m.date), m.kind, m.who, m.method, m.amountIn ? rs(m.amountIn) : null, m.amountOut ? rs(m.amountOut) : null, m.note]),
    { totalLabel: "Total" },
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}

const TYPE: Record<string, string> = { hospital: "Hospital", pharmacy: "Pharmacy", walkin: "Walk-in" };

/** The price list for a customer (Export to Excel on the price list): one price, never cost. */
export async function priceListWorkbook(v: PriceListView, shown: CatalogItem[], forName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SURGICOZ";
  const who = forName ? ` for ${forName}` : v.type === "hospital" ? " for hospitals" : "";
  addSheet(
    wb,
    "Price list",
    `${v.business.name}: price list${who}`,
    `Prices on ${formatDate(v.today as IsoDay)}. Prices can change.${v.business.phone ? ` Call or WhatsApp ${v.business.phone}.` : ""}`,
    [
      { header: "Category", width: 22, type: "text" },
      { header: "Item", width: 40, type: "text" },
      { header: "Code", width: 16, type: "text" },
      { header: "Unit", width: 9, type: "text" },
      { header: "Price", width: 14, type: "money" },
      { header: "Stock", width: 14, type: "text" },
    ],
    shown.map((i) => () => [i.category || "Other", i.name, i.sku, i.unit, rs(i.price), i.inStock ? "In stock" : "Out of stock"]),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export const priceListFilename = (v: PriceListView, forName: string) =>
  `${v.business.name} price list${forName ? ` for ${forName}` : v.type === "hospital" ? " for hospitals" : ""} ${formatDate(v.today as IsoDay)}.xlsx`.replace(/[^\w .-]+/g, "-");

/** The product list with stock and prices, for the owner (Inventory → Export). */
export async function productsWorkbook(business: string, rows: ProductRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SURGICOZ";
  addSheet(
    wb,
    "Products",
    `${business}: products`,
    "Cost and prices are private to the shop. For customers, export the price list instead.",
    [
      { header: "Code", width: 16, type: "text" },
      { header: "Product", width: 40, type: "text" },
      { header: "Category", width: 22, type: "text" },
      { header: "Unit", width: 9, type: "text" },
      { header: "In stock", width: 11, type: "int" },
      { header: "Minimum", width: 11, type: "int" },
      { header: "Cost", width: 14, type: "money" },
      { header: "Hospital price", width: 16, type: "money" },
      { header: "Pharmacy price", width: 16, type: "money" },
    ],
    rows.map((p) => () => [p.sku, p.name, p.categoryName, p.unit, p.inStock, p.minStock, rs(p.costPrice), rs(p.hospitalPrice), rs(p.pharmacyPrice)]),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function statementWorkbook(business: string, name: string, rows: StatementRow[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "SURGICOZ";
  addSheet(
    wb,
    "Statement",
    `${business}: statement of ${name}`,
    "",
    [
      { header: "Date", width: 14, type: "text" },
      { header: "What happened", width: 48, type: "text" },
      { header: "Bill", width: 14, type: "money" },
      { header: "Paid", width: 14, type: "money" },
      { header: "Balance after", width: 16, type: "money" },
    ],
    rows.map((x) => () => [x.date ? formatDate(x.date) : "", x.entry, rs(x.bill), rs(x.paid), rs(x.balance)]),
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
