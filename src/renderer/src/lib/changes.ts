import type { ChangeRow } from "@shared/api";
import { formatRs } from "@shared/money";

/** The audit log in plain words, for Settings → Recent changes. */
const TEXT: Record<string, string> = {
  "backup.create": "Backup made",
  "batch.bulk_update": "Batch details changed",
  "batch.release": "Batch released for sale",
  "batch.stop_sale": "Sale of a batch stopped",
  "batch.update": "Batch edited",
  "batch.write_off": "Batch taken off the shelf",
  "bin.delete_for_good": "Deleted for good",
  "category.create": "Category added",
  "category.delete": "Category deleted",
  "category.rename": "Category renamed",
  "category.restore": "Category put back",
  "customer.create": "Customer added",
  "customer.delete": "Customer deleted",
  "customer.restore": "Customer put back",
  "customer.update": "Customer edited",
  "expense.create": "Expense added",
  "expense.delete": "Expense deleted",
  "expense.restore": "Expense put back",
  "expense.update": "Expense edited",
  "payment.delete": "Payment deleted",
  "payment.pay": "Wholesaler paid",
  "payment.receive": "Payment received",
  "payment.refund_in": "Money back from a wholesaler",
  "payment.restore": "Payment put back",
  "payment.update": "Payment edited",
  "product.create": "Product added",
  "product.delete": "Product deleted",
  "product.photo": "Photo changed",
  "product.photo_remove": "Photo removed",
  "product.price_change": "Price changed",
  "product.restore": "Product put back",
  "purchase.delete": "Purchase deleted",
  "purchase.order": "Purchase order saved",
  "purchase.receive": "Purchase received",
  "purchase.restore": "Purchase put back",
  "return.create": "Return saved",
  "return.delete": "Return deleted",
  "return.restore": "Return put back",
  "return.update": "Return edited",
  "return.superseded": "Return edited",
  "sale.create": "Bill saved",
  "sale.delete": "Bill deleted",
  "sale.restore": "Bill put back",
  "sale.update": "Bill edited",
  "settings.sales_tax": "Sales tax setting changed",
  "settings.update": "Business details changed",
  "settings.warranty": "Warranty details changed",
  "stock.add": "Stock added",
  "stock.change_delete": "Stock change deleted",
  "stock.change_edit": "Stock change edited",
  "stock.change_restore": "Stock change put back",
  "stock.opening": "Stock in hand entered",
  "supplier.create": "Wholesaler added",
  "supplier.delete": "Wholesaler deleted",
  "supplier.restore": "Wholesaler put back",
  "supplier.return": "Stock sent back",
  "supplier.return_delete": "Sent back entry deleted",
  "supplier.return_restore": "Sent back entry put back",
  "supplier.return_update": "Sent back entry edited",
  "supplier.update": "Wholesaler edited",
  "support.close": "Support question closed",
  "support.open": "Support question sent",
  undo: "Last change undone",
};
const PRICE: [string, string][] = [
  ["costPrice", "cost"],
  ["hospitalPrice", "hospital"],
  ["pharmacyPrice", "pharmacy"],
];

function read(json: string | null): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(json ?? "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function changeText(c: ChangeRow): string {
  const before = read(c.before);
  const after = read(c.after);
  const label = TEXT[c.action] ?? (c.action.charAt(0).toUpperCase() + c.action.slice(1)).replace(/[._]/g, " ");
  // Settings only say what kind of change it was: their details are private.
  if (c.action.startsWith("settings.")) return label;
  const what = ["name", "title", "invoiceNo", "billRef", "number", "batchNo"].map((k) => after[k] || before[k]).find((v) => typeof v === "string" && v);
  const prices = PRICE.filter(([k]) => typeof before[k] === "number" && typeof after[k] === "number" && before[k] !== after[k]).map(([k, l]) => `${l} ${formatRs(before[k] as number)} to ${formatRs(after[k] as number)}`);
  return [label, what ? `: ${what as string}` : "", prices.length ? `, ${prices.join(", ")}` : ""].join("");
}
