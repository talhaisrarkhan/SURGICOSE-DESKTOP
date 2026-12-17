import { Link, useSearchParams } from "react-router";
import { FileText, Plus, Search, Tags } from "lucide-react";
import type { BatchRow, InventoryView } from "@shared/api";
import { formatRs } from "@shared/money";
import { daysOfStock, NOT_RECORDED } from "@shared/stock";
import { PageHead } from "../../components/Layout";
import { ActionButton, Chip, ClickRow, ExpiryChip, ProductImage, Table } from "../../components/StockUi";
import { useApi } from "../../lib/query";
import { CategoryModal } from "./CategoryModal";
import { ProductDetailModal } from "./ProductDetail";
import { ProductFormModal } from "./ProductForm";

const TABS = ["all", "low", "near", "dead", "hot"] as const;
type Tab = (typeof TABS)[number];

/** Inventory (brief §6.5). The tab, search and open dialog live in the URL, so links can open them. */
export function Inventory() {
  const [sp, setSp] = useSearchParams();
  const tab: Tab = (TABS as readonly string[]).includes(sp.get("tab") ?? "") ? (sp.get("tab") as Tab) : "all";
  const q = sp.get("q") ?? "";
  const inv = useApi(["inventory", "list"], () => window.api.inventory.list());

  /** Changes some URL params, keeping the rest. null removes one. */
  const patch = (p: Record<string, string | null>) =>
    setSp(
      (cur) => {
        const n = new URLSearchParams(cur);
        for (const [k, v] of Object.entries(p)) if (v === null || v === "") n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );
  const closeModal = () => patch({ p: null, edit: null, new: null, categories: null });

  const d = inv.data;
  const ql = q.trim().toLowerCase();
  const match = (name: string, sku = "") => !ql || `${name} ${sku}`.toLowerCase().includes(ql);

  let body: React.ReactNode = <p className="p-5 text-sm text-muted">{inv.error ? inv.error.message : "Loading…"}</p>;
  if (d) {
    if (tab === "near" || tab === "dead") body = <BatchTable batches={(tab === "near" ? d.expiring : d.expired).filter((b) => match(b.productName))} today={d.today} kind={tab} open={(id) => patch({ p: id })} />;
    else if (tab === "hot") body = <HotTable inv={d} match={match} open={(id) => patch({ p: id })} />;
    else {
      const list = d.rows.filter((p) => match(p.name, p.sku) && (tab === "all" || p.low));
      body = (
        <Table head={["Product", "Code", "Batch", ">In stock", "Next expiry", ">Bought at", ">Sale price", ""]} empty={ql ? "No product matches. Try a shorter word." : tab === "low" ? "Nothing is below its minimum stock." : "No products yet. Add your first one."}>
          {list.map((p) => (
            <ClickRow key={p.id} onOpen={() => patch({ p: p.id })} label={p.name}>
              <td>
                <span className="flex items-center gap-3">
                  <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} className="size-10 flex-none border border-line" />
                  <span>
                    {p.name} <span className="text-muted">{p.unit}</span>
                  </span>
                </span>
              </td>
              <td className="font-mono text-[13px] whitespace-nowrap">{p.sku}</td>
              <td className={`whitespace-nowrap ${p.batchLabel === NOT_RECORDED || p.batchLabel === "-" ? "text-muted" : ""}`}>
                <span className={p.sellableBatches === 1 && p.batchLabel !== NOT_RECORDED ? "font-mono text-[13px]" : ""}>{p.batchLabel}</span>
              </td>
              <td className={`r ${p.low ? "text-bad" : ""}`}>{p.inStock}</td>
              <td>
                {p.inStock > 0 ? <ExpiryChip expiry={p.nextExpiry} today={d.today} hasExpiry={p.hasExpiry} /> : <span className="text-muted">-</span>}
              </td>
              <td className="r">{formatRs(p.costPrice)}</td>
              <td className={`r ${p.priceIsEstimate ? "text-muted" : ""}`} title={p.priceIsEstimate ? "Estimate: cost + 15%" : "Hospital price"}>
                {formatRs(p.hospitalPrice)}
                {p.pharmacyPrice !== p.hospitalPrice ? <small className="block text-[12px] text-muted">pharmacy {formatRs(p.pharmacyPrice)}</small> : null}
                {p.priceIsEstimate ? <small className="block font-mono text-[11px] uppercase tracking-wide">Estimate</small> : null}
              </td>
              <td className="r">
                <span className="inline-flex items-center gap-2">
                  {p.low ? <Chip kind="warn">Order more</Chip> : null}
                  <button type="button" className="btn btn-outline" onClick={() => patch({ edit: p.id })} aria-label={`Edit ${p.name}`}>
                    Edit
                  </button>
                </span>
              </td>
            </ClickRow>
          ))}
        </Table>
      );
    }
  }

  const lowCount = d?.rows.filter((p) => p.low).length ?? 0;
  const nEstimate = d?.rows.filter((p) => p.priceIsEstimate).length ?? 0;
  const tabs: [Tab, string][] = [
    ["all", "All"],
    ["low", `Low (${lowCount})`],
    ["near", `Expiring (${d?.expiring.length ?? 0})`],
    ["dead", `Expired (${d?.expired.length ?? 0})`],
    ["hot", "High demand"],
  ];

  let modal: React.ReactNode = null;
  if (sp.get("categories")) modal = <CategoryModal onClose={closeModal} />;
  else if (sp.get("new")) modal = <ProductFormModal id={null} onClose={closeModal} onSaved={(id) => patch({ new: null, p: id })} />;
  else if (sp.get("edit")) modal = <ProductFormModal key={sp.get("edit")} id={sp.get("edit")} onClose={closeModal} onSaved={(id) => patch({ edit: null, p: id })} />;
  else if (sp.get("p")) modal = <ProductDetailModal id={sp.get("p")!} onClose={closeModal} onEdit={(id) => patch({ p: null, edit: id })} />;

  return (
    <>
      <PageHead title="Inventory">
        <Link to="/price-list" className="btn btn-outline">
          <FileText size={16} strokeWidth={1.5} aria-hidden /> Price list
        </Link>
        <button type="button" className="btn btn-outline" onClick={() => patch({ categories: "1" })}>
          <Tags size={16} strokeWidth={1.5} aria-hidden /> Categories
        </button>
        <button type="button" className="btn btn-primary" onClick={() => patch({ new: "1" })}>
          <Plus size={16} strokeWidth={1.5} aria-hidden /> Add product
        </button>
      </PageHead>
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative block w-[320px]">
          <span className="sr-only">Search stock</span>
          <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input !pl-10" type="search" placeholder="Search by name or code" value={q} onChange={(e) => patch({ q: e.target.value })} />
        </label>
        <nav aria-label="Stock lists" className="inline-flex max-w-full flex-wrap overflow-hidden rounded-xl border border-line bg-paper">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => patch({ tab: k === "all" ? null : k })}
              aria-current={tab === k ? "page" : undefined}
              className={`inline-flex min-h-11 items-center whitespace-nowrap border-r border-line px-3.5 text-[13px] font-medium last:border-r-0 ${tab === k ? "bg-ink text-on-ink" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>
      {nEstimate ? (
        <p className="note text-warn">
          {nEstimate} product{nEstimate === 1 ? "" : "s"} came from your 8 Dec bills with only the buying rate. Their sale prices are set to cost + 15% for now. Press Edit to set the real price.
        </p>
      ) : null}
      <section className="card">{body}</section>
      {modal}
    </>
  );
}

function BatchTable({ batches, today, kind, open }: { batches: BatchRow[]; today: string; kind: "near" | "dead"; open: (productId: string) => void }) {
  return (
    <Table head={["Product", "Batch", "Wholesaler", "Expiry", ">Qty", ">Value", ""]} empty={kind === "near" ? "No batch expires within 90 days." : "No expired stock on the shelf."}>
      {batches.map((b) => (
        <ClickRow key={b.id} onOpen={() => open(b.productId)} label={b.productName}>
          <td>
            {b.productName} <span className="text-muted">{b.productUnit}</span>
          </td>
          <td className="font-mono text-[13px] whitespace-nowrap">{b.batchNo}</td>
          <td className="text-muted">{b.supplierName ?? "Opening stock"}</td>
          <td>
            <ExpiryChip expiry={b.expiryDate} today={today} />
          </td>
          <td className="r">{b.qtyOnHand}</td>
          <td className="r">{formatRs(b.qtyOnHand * b.cost)}</td>
          <td className="r">
            {kind === "dead" ? (
              <ActionButton run={() => window.api.inventory.writeOff(b.id)} label="Write off" confirm={`Write off ${b.qtyOnHand}?`} />
            ) : (
              <ActionButton run={() => window.api.inventory.stopSale(b.id)} label="Stop sale" confirm="Confirm stop" />
            )}
          </td>
        </ClickRow>
      ))}
    </Table>
  );
}

function HotTable({ inv, match, open }: { inv: InventoryView; match: (name: string, sku: string) => boolean; open: (id: string) => void }) {
  const hot = useApi(["inventory", "hot"], () => window.api.inventory.highDemand());
  const byId = new Map(inv.rows.map((p) => [p.id, p]));
  const list = (hot.data ?? []).map((h) => ({ ...h, p: byId.get(h.productId) })).filter((x) => x.p && match(x.p.name, x.p.sku));
  return (
    <Table head={["Product", ">Bills", ">Sold, 30 days", ">In stock", "Stock will last", ""]} empty={hot.data ? "No sales in the last 30 days." : "Loading…"}>
      {list.map(({ p, bills, qty }) => {
        const d = daysOfStock(p!.inStock, qty);
        return (
          <ClickRow key={p!.id} onOpen={() => open(p!.id)} label={p!.name}>
            <td>
              {p!.name} <span className="text-muted">{p!.unit}</span>
            </td>
            <td className="r">{bills}</td>
            <td className="r">{qty}</td>
            <td className="r">{p!.inStock}</td>
            <td>
              {!p!.inStock ? (
                <Chip kind="bad">Out of stock</Chip>
              ) : d !== null && d <= 15 ? (
                <Chip kind="warn">About {d === 1 ? "1 day" : `${d} days`}</Chip>
              ) : d !== null && d > 90 ? (
                "Over 3 months"
              ) : (
                `About ${d} days`
              )}
            </td>
            <td className="r">
              <Link className="btn btn-outline" to={`/purchases?order=${p!.id}`}>
                Order
              </Link>
            </td>
          </ClickRow>
        );
      })}
    </Table>
  );
}
