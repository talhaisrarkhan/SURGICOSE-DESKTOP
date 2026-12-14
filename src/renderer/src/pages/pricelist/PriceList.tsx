import { useSearchParams } from "react-router";
import { Copy, FileDown, FileSpreadsheet, MessageCircle, Printer } from "lucide-react";
import type { CatalogItem, CustomerOption, PriceListView } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { priceListText } from "@shared/pricelist";
import { whatsappLink } from "@shared/whatsapp";
import { PageHead } from "../../components/Layout";
import { Chip, ProductImage } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

/**
 * Price list for customers (print, PDF, WhatsApp, Excel). It shows ONLY the price the chosen
 * customer pays: hospitals the hospital price, pharmacies and walk-ins the pharmacy price.
 * Cost and the other price are never on it (the app does not even send them to this page).
 *
 * URL: ?for=hospital|pharmacy|<customer id>&cat=<category id>&stock=1&photos=1
 */
export function PriceList() {
  const [sp, setSp] = useSearchParams();
  const customers = useApi(["customers", "list"], () => window.api.customers.list());
  const named = (customers.data ?? []).filter((c) => !c.isWalkIn);
  const pick = sp.get("for") ?? "pharmacy";
  const customer = named.find((c) => c.id === pick) ?? null;
  const type: "hospital" | "pharmacy" = customer ? (customer.type === "hospital" ? "hospital" : "pharmacy") : pick === "hospital" ? "hospital" : "pharmacy";
  const list = useApi(["catalog", "price-list", type], () => window.api.catalog.priceList({ type }));

  const set = (k: string, v: string | null) => {
    const n = new URLSearchParams(sp);
    if (v === null) n.delete(k);
    else n.set(k, v);
    setSp(n, { replace: true });
  };

  const v = list.data;
  const cat = sp.get("cat");
  const inStockOnly = sp.get("stock") === "1";
  const photos = sp.get("photos") === "1";
  const shown = v ? v.items.filter((i) => (!cat || i.categoryId === cat) && (!inStockOnly || i.inStock)) : [];
  const forName = customer?.name ?? "";

  async function run<T>(fn: () => Promise<T>, done: (r: T) => void) {
    try {
      done(await fn());
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  const fileName = `Price list${forName ? ` for ${forName}` : ""} ${v ? formatDate(v.today) : ""}`;

  return (
    <>
      <div className="no-print grid gap-[18px]">
        <PageHead title="Price list" sub="For your customers: only the price they pay. Cost and other prices are never shown.">
          <button type="button" className="btn btn-outline" disabled={!v} onClick={() => void run(() => window.api.print.page({ silent: false }), (r) => r && toast(r.message))}>
            <Printer size={16} strokeWidth={1.5} aria-hidden /> Print
          </button>
          <button type="button" className="btn btn-outline" disabled={!v} onClick={() => void run(() => window.api.print.pdf(fileName), (r) => r && toast(`Saved ${r.path}`))}>
            <FileDown size={16} strokeWidth={1.5} aria-hidden /> Save as PDF
          </button>
          <button
            type="button"
            className="btn btn-outline"
            disabled={!v}
            onClick={() => void run(() => window.api.catalog.priceListExcel({ type, categoryId: cat, inStockOnly, forName }), (r) => r && toast(`Saved ${r.path}`))}
          >
            <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden /> Export to Excel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!v}
            onClick={() => void run(() => window.api.app.copy(priceListText(v!, shown, forName, formatDate)), () => toast("Price list copied. Paste it in WhatsApp."))}
          >
            <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy for WhatsApp
          </button>
          {customer && whatsappLink(customer.whatsapp || customer.phone) ? (
            <button
              type="button"
              className="btn btn-outline"
              disabled={!v}
              onClick={() =>
                void run(async () => {
                  await window.api.app.copy(priceListText(v!, shown, forName, formatDate));
                  await window.api.app.openExternal(whatsappLink(customer.whatsapp || customer.phone)!);
                }, () => toast(`Copied. Paste it in the chat with ${customer.name}.`))
              }
            >
              <MessageCircle size={16} strokeWidth={1.5} aria-hidden /> WhatsApp {customer.name}
            </button>
          ) : null}
        </PageHead>

        <div className="card flex flex-wrap items-end gap-4 p-4">
          <label className="field min-w-[280px]">
            <span>Prices for</span>
            <select className="input" value={customer ? customer.id : type} onChange={(e) => set("for", e.target.value)} data-testid="price-for">
              <option value="hospital">Hospitals (hospital price)</option>
              <option value="pharmacy">Pharmacies and walk-in (pharmacy price)</option>
              {named.length ? (
                <optgroup label="A customer">
                  {named.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.type === "hospital" ? "hospital" : "pharmacy"})
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </label>
          <label className="field min-w-[220px]">
            <span>Category</span>
            <select className="input" value={cat ?? ""} onChange={(e) => set("cat", e.target.value || null)}>
              <option value="">All categories</option>
              {v?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[14px]">
            <input type="checkbox" checked={inStockOnly} onChange={(e) => set("stock", e.target.checked ? "1" : null)} /> Only items in stock
          </label>
          <label className="flex min-h-11 items-center gap-2 text-[14px]">
            <input type="checkbox" checked={photos} onChange={(e) => set("photos", e.target.checked ? "1" : null)} /> Show photos
          </label>
        </div>
      </div>

      {!v ? <p className="note">{list.error ? list.error.message : "Loading…"}</p> : <Sheet v={v} shown={shown} customer={customer} photos={photos} />}
    </>
  );
}

function Sheet({ v, shown, customer, photos }: { v: PriceListView; shown: CatalogItem[]; customer: CustomerOption | null; photos: boolean }) {
  const groups = new Map<string, CatalogItem[]>();
  for (const i of shown) groups.set(i.category || "Other", [...(groups.get(i.category || "Other") ?? []), i]);
  return (
    <article className="bill card mx-auto w-full max-w-[900px] p-12" aria-label="Price list" data-testid="price-sheet">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">{v.business.name}</h1>
          {v.business.address ? <p className="m-0 mt-1 text-[13px] text-muted">{v.business.address}</p> : null}
          {v.business.phone ? <p className="m-0 text-[13px] text-muted">{v.business.phone}</p> : null}
        </div>
        <div className="text-right">
          <p className="m-0 text-[13px] uppercase tracking-[.08em] text-muted">Price list</p>
          <p className="m-0 text-[17px] font-semibold">{customer ? customer.name : v.type === "hospital" ? "For hospitals" : "For pharmacies"}</p>
          <p className="m-0 text-[13px]">Prices on {formatDate(v.today)}</p>
        </div>
      </div>
      {!shown.length ? <p className="note mt-6">No items to show. Choose another category, or include items that are out of stock.</p> : null}
      {[...groups].map(([name, items]) => (
        <section key={name} className="mt-6 break-inside-avoid-page">
          <h2 className="m-0 border-b border-line pb-1.5 text-[15px] font-semibold">{name}</h2>
          <table className="tbl">
            <thead className="sr-only">
              <tr>
                {photos ? <th>Photo</th> : null}
                <th>Item</th>
                <th>Unit</th>
                <th className="r">Price</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="break-inside-avoid">
                  {photos ? (
                    <td className="w-[64px]">
                      <ProductImage id={i.id} version={i.imageVersion} hasPhoto={i.hasPhoto} name={i.name} className="h-12 w-12" />
                    </td>
                  ) : null}
                  <td>
                    {i.name}
                    {i.sku ? <small className="block font-mono text-[11px] text-muted">{i.sku}</small> : null}
                  </td>
                  <td className="text-muted">{i.unit}</td>
                  <td className="r whitespace-nowrap font-medium">
                    {formatRs(i.price)}
                    {i.inStock ? null : (
                      <span className="ml-2">
                        <Chip>Out of stock</Chip>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
      <p className="mt-8 text-center text-[13px] text-muted">
        Prices can change. {v.business.phone ? `To order, call or WhatsApp ${v.business.phone}.` : "Contact us to order."}
      </p>
    </article>
  );
}
