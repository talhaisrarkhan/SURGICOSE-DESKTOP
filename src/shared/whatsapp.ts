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
