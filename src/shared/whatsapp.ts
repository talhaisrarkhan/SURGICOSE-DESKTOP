import { formatRs, type Paisa } from "./money";

/** wa.me link for a Pakistani number: digits only, a leading 0 becomes 92. Null when empty. */
export function whatsappLink(number: string): string | null {
  let d = number.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = "92" + d.slice(1);
  if (d.length < 10) return null;
  return `https://wa.me/${d}`;
}

/** The payment reminder the owner pastes into WhatsApp. */
export function reminderText(v: { customer: string; business: string; balance: Paisa; pastDue: Paisa }): string {
  return (
    `Hello ${v.customer},\n` +
    `Your balance with ${v.business} is ${formatRs(v.balance)}` +
    (v.pastDue > 0 ? `, of which ${formatRs(v.pastDue)} is past due` : "") +
    `. Please arrange the payment. Thank you.`
  );
}

const PAID_BY: Record<string, string> = { cash: "cash", jazzcash: "JazzCash", bank: "bank transfer", credit: "credit" };
export const paidByText = (m: string) => PAID_BY[m] ?? m;

/** The plain-text bill for "Copy for WhatsApp" (§6.3). */
export function billText(
  biz: { businessName: string },
  s: {
    invoiceNo: string;
    date: string;
    tax: number;
    subtotal: number;
    discount: number;
    total: number;
    paidAtSale: number;
    paymentMethod: string;
    returnedTotal: number;
    balance: number | null;
    customer: { name: string };
    lines: { name: string; qty: number; unitPrice: number }[];
  },
  formatDate: (d: string) => string,
): string {
  return [
    `*${biz.businessName}*`,
    `${s.tax > 0 ? "Sales tax invoice" : "Bill"} ${s.invoiceNo}, ${formatDate(s.date)}`,
    `For: ${s.customer.name}`,
    "",
    ...s.lines.map((l) => `${l.name} x ${l.qty} @ ${formatRs(l.unitPrice)} = ${formatRs(l.qty * l.unitPrice)}`),
    "",
    `Subtotal: ${formatRs(s.subtotal)}`,
    ...(s.discount ? [`Discount: -${formatRs(s.discount)}`] : []),
    ...(s.tax ? [`Sales tax: ${formatRs(s.tax)}`] : []),
    `*Total: ${formatRs(s.total)}*`,
    s.paymentMethod === "credit" ? `On credit${s.paidAtSale ? `, advance paid ${formatRs(s.paidAtSale)}` : ""}` : `Paid by ${paidByText(s.paymentMethod)}`,
    ...(s.returnedTotal ? [`Returned: -${formatRs(s.returnedTotal)}`] : []),
    ...(s.balance !== null ? [`Your balance today: ${formatRs(s.balance)}`] : []),
    "",
    "Thank you for your business.",
  ].join("\n");
}
