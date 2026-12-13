/** Batch trace text shared by the screen and the tests (brief §6.8). */
import type { Trace, TraceStatus } from "./api";
import { formatDate } from "./dates";

export const STATUS_LABEL: Record<TraceStatus, string> = {
  for_sale: "For sale",
  stopped: "Sale stopped",
  expired: "Expired",
  written_off: "Written off",
  sold_out: "Sold out",
};

/** Plain text for WhatsApp: who to call about this batch. */
export function recallText(tr: Trace, business: string): string {
  const b = tr.batch;
  const head = `Recall list, ${business}\n${b.productName} (${b.sku}), batch ${b.batchNo}${b.expiryDate ? `, expiry ${formatDate(b.expiryDate)}` : ""}`;
  if (!tr.recipients.length) return `${head}\nNo customer has received this batch.`;
  const body = tr.recipients.map(
    (r, i) => `${i + 1}. ${r.customer}${r.phone ? ` (${r.phone})` : ""}: ${r.qty} ${b.unit}, bill${r.bills.length > 1 ? "s" : ""} ${r.bills.map((x) => x.invoiceNo).join(", ")}`,
  );
  return `${head}\nSent out: ${tr.sentOut} ${b.unit} to ${tr.recipients.length} customer${tr.recipients.length === 1 ? "" : "s"}\nStill in stock: ${tr.inStock}\n\n${body.join("\n")}`;
}
