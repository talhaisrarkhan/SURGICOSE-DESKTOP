/** The price list as plain text for WhatsApp: only the price this customer type pays. */
import type { CatalogItem, PriceListView } from "./api";
import { formatRs } from "./money";

export function priceListText(v: PriceListView, shown: CatalogItem[], forName: string, fmtDate: (d: string) => string): string {
  const head = [`*${v.business.name}*`, `Price list${forName ? ` for ${forName}` : v.type === "hospital" ? " for hospitals" : ""}, ${fmtDate(v.today)}`, ""];
  const byCat = new Map<string, CatalogItem[]>();
  for (const i of shown) byCat.set(i.category || "Other", [...(byCat.get(i.category || "Other") ?? []), i]);
  const body: string[] = [];
  for (const [cat, list] of byCat) {
    body.push(`*${cat}*`);
    for (const i of list) body.push(`${i.name} (${i.unit}): ${formatRs(i.price)}${i.inStock ? "" : " (out of stock)"}`);
    body.push("");
  }
  const foot = ["Prices can change. Reply with the items and quantities you need.", v.business.phone ? `Call or WhatsApp: ${v.business.phone}` : ""].filter(Boolean);
  return [...head, ...body, ...foot].join("\n");
}
