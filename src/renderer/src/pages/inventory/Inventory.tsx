import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Barcode as BarcodeIcon, Check, Download, Pencil, Plus, Tag } from "lucide-react";
import type { BatchRow, CategoryInfo, InventoryView, OrderSuggestion, ProductRow } from "@shared/api";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { act, openDialog } from "../../components/Dialogs";
import { Acts, Chips, DeleteAct, EditAct, Empty, IconAct, SearchBox, Tabs, usePager, useUrl } from "../../components/Kit";
import { PageHead } from "../../components/Layout";
import { addStockForm, deleteProduct, editBatchForm, takeOffShelf } from "../../components/StockForms";
import { Chip, ClickRow, ExpiryChip, ProductImage, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";
import { PriceList } from "../pricelist/PriceList";
import { CategoryModal } from "./CategoryModal";
import { productForm } from "./ProductForm";

type Tab = "products" | "batches" | "order" | "price";
const TAB_KEYS: Tab[] = ["products", "batches", "order", "price"];

/** Inventory: products, batches with their expiry, what to order, and the customers' price list. */
export function Inventory() {
  const { sp, patch } = useUrl();
  const inv = useApi(["inventory", "list"], () => window.api.inventory.list());
  const cats = useApi(["inventory", "categories"], () => window.api.inventory.categories());
  const tab = TAB_KEYS.find((t) => t === sp.get("tab")) ?? "products";
  const d = inv.data;
  const low = d?.rows.filter((r) => r.low).length ?? 0;
  return (
    <>
      <PageHead title="Inventory" sub={d ? `${d.rows.length} products. Stock worth ${formatRs(d.stockValue)} at cost.` : undefined}>
        <button type="button" className="btn btn-outline" onClick={() => openDialog((close) => <CategoryModal onClose={close} />)}>
          <Tag size={18} strokeWidth={1.75} aria-hidden /> Categories
        </button>
        <button type="button" className="btn btn-accent" onClick={() => productForm(null)}>
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Add product
        </button>
      </PageHead>
      <div className="no-print">
        <Tabs
          label="Inventory"
          value={tab}
          onChange={(t) => patch({ tab: t === "products" ? null : t, q: null, show: null })}
          items={[
            ["products", "Products"],
            ["batches", "Batches and expiry"],
            ["order", `Order more (${low})`],
            ["price", "Price list"],
          ]}
        />
      </div>
      {tab === "price" ? <PriceList /> : null}
      {tab === "order" ? <OrderMore /> : null}
      {tab === "products" || tab === "batches" ? (
        !d || !cats.data ? (
          <p className="note">{(inv.error ?? cats.error)?.message ?? "Loading…"}</p>
        ) : tab === "products" ? (
          <Products d={d} cats={cats.data} />
        ) : (
          <Batches d={d} />
        )
      ) : null}
    </>
  );
}

/* -------------------------------------------------------------- products */

type PriceKey = "cost" | "hospital" | "pharmacy";
type Edits = Record<string, Partial<Record<PriceKey, string>>>;
const PRICE_LABEL: Record<PriceKey, string> = { cost: "Cost", hospital: "Hospital price", pharmacy: "Pharmacy price" };
const priceOf = (p: ProductRow, k: PriceKey) => (k === "cost" ? p.costPrice : k === "hospital" ? p.hospitalPrice : p.pharmacyPrice);

function Products({ d, cats }: { d: InventoryView; cats: CategoryInfo[] }) {
  const { sp, patch } = useUrl();
  const [edits, setEdits] = useState<Edits | null>(null);
  const [busy, setBusy] = useState(false);
  const q = sp.get("q") ?? "";
  const show = sp.get("show") ?? "";
  const ql = q.trim().toLowerCase();
  const rows = d.rows.filter((p) => (!show || (show === "low" ? p.low : p.categoryId === show)) && `${p.name} ${p.sku}`.toLowerCase().includes(ql));

  async function savePrices() {
    const out: { id: string; cost?: string; hospital?: string; pharmacy?: string }[] = [];
    for (const [id, e] of Object.entries(edits ?? {})) {
      const p = d.rows.find((r) => r.id === id);
      if (!p) continue;
      const row: (typeof out)[number] = { id };
      for (const k of Object.keys(e) as PriceKey[]) {
        const n = parseRupees(e[k]!);
        if (n === null || n < 0) {
          document.getElementById(`price-${id}-${k}`)?.focus();
          return toast(`Check the prices of ${p.name}`, true);
        }
        if (n !== priceOf(p, k)) row[k] = e[k];
      }
      if (Object.keys(row).length > 1) out.push(row);
    }
    if (!out.length) return setEdits(null);
    setBusy(true);
    if (await act(() => window.api.inventory.savePrices(out))) setEdits(null);
    setBusy(false);
  }
  async function excel() {
    try {
      const r = await window.api.inventory.excel();
      if (r) toast(`Saved ${r.path}`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder="Search name or code" />
        {edits ? (
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEdits(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void savePrices()}>
              <Check size={18} strokeWidth={1.75} aria-hidden /> Save prices
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-outline" onClick={() => setEdits({})}>
              <Pencil size={18} strokeWidth={1.75} aria-hidden /> Edit prices
            </button>
            <button type="button" className="btn btn-outline" onClick={() => void excel()}>
              <Download size={18} strokeWidth={1.75} aria-hidden /> Export
            </button>
          </>
        )}
      </div>
      <Chips label="Category" value={show} onChange={(k) => patch({ show: k || null })} items={[["", "All"], ...cats.map((c) => [c.id, c.name] as [string, string]), ["low", "Running low"]]} />
      <section className="card">
        <ProductTable key={`${ql}|${show}`} rows={rows} edits={edits} onEdit={(id, k, v) => setEdits((x) => ({ ...x, [id]: { ...x?.[id], [k]: v } }))} />
      </section>
    </>
  );
}

function ProductTable({ rows, edits, onEdit }: { rows: ProductRow[]; edits: Edits | null; onEdit: (id: string, k: PriceKey, v: string) => void }) {
  const nav = useNavigate();
  const [paged, pager] = usePager(rows);
  // While prices are edited the whole list shows, so typed prices are never on a hidden page.
  const shown = edits ? rows : paged;
  const price = (p: ProductRow, k: PriceKey) =>
    edits ? (
      <input
        id={`price-${p.id}-${k}`}
        className="input !w-[104px] text-right"
        inputMode="decimal"
        autoComplete="off"
        aria-label={`${PRICE_LABEL[k]} of ${p.name}`}
        value={edits[p.id]?.[k] ?? paisaToInput(priceOf(p, k))}
        onChange={(e) => onEdit(p.id, k, e.target.value)}
      />
    ) : k === "cost" ? (
      formatRs(p.costPrice)
    ) : (
      <b>{formatRs(priceOf(p, k))}</b>
    );
  return (
    <>
      <Table
        head={["Product", ">In stock", ">Cost", ">Hospital", ">Pharmacy", ""]}
        empty="No product matches"
        emptyMore={
          <button type="button" className="btn btn-accent mt-2" onClick={() => productForm(null)}>
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add product
          </button>
        }
      >
        {shown.map((p) => (
          <ClickRow key={p.id} onOpen={() => !edits && nav(`/inventory/${p.id}`)} label={p.name}>
            <td>
              <span className="flex items-center gap-3">
                <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} className="size-11 flex-none border border-line" />
                <span>
                  <b>{p.name}</b>
                  <span className="sub">
                    {p.sku}, {p.categoryName}
                    {p.priceIsEstimate ? <span className="text-warn">, estimated price</span> : null}
                  </span>
                </span>
              </span>
            </td>
            <td className="r">
              <b className={p.inStock <= 0 ? "text-bad" : p.low ? "text-warn" : ""}>{p.inStock}</b> <span className="text-muted">{p.unit}</span>
              {p.inStock <= 0 ? <span className="sub">Out of stock</span> : p.low ? <span className="sub">Below {p.minStock}</span> : null}
            </td>
            <td className="r">{price(p, "cost")}</td>
            <td className="r">{price(p, "hospital")}</td>
            <td className="r">{price(p, "pharmacy")}</td>
            <td className="r">
              {edits ? null : (
                <Acts>
                  <IconAct icon={Plus} label={`Add stock of ${p.name}`} onClick={() => addStockForm({ id: p.id, name: p.name, cost: p.costPrice, inStock: p.inStock })} />
                  <EditAct what={p.name} onClick={() => productForm(p.id)} />
                  <DeleteAct what={p.name} onClick={() => deleteProduct({ id: p.id, name: p.name, units: p.inStock })} />
                </Acts>
              )}
            </td>
          </ClickRow>
        ))}
      </Table>
      {edits ? null : pager}
    </>
  );
}

/* --------------------------------------------------------------- batches */

const SHOW = [
  ["all", "All"],
  ["expired", "Expired"],
  ["soon", "Within 90 days"],
  ["none", "Batch not recorded"],
  ["stopped", "Sale stopped"],
] as const;
type Show = (typeof SHOW)[number][0];

function Batches({ d }: { d: InventoryView }) {
  const { sp, patch } = useUrl();
  const q = sp.get("q") ?? "";
  const show: Show = SHOW.find((s) => s[0] === sp.get("show"))?.[0] ?? "all";
  const ql = q.trim().toLowerCase();
  const list = { all: d.batches, expired: d.expired, soon: d.expiring, stopped: d.stopped, none: d.batches.filter((b) => b.batchNo === NOT_RECORDED) }[show];
  const sku = new Map(d.rows.map((r) => [r.id, r.sku]));
  // A label's barcode holds CODE/BATCH.
  const rows = list.filter((b) => `${b.productName} ${b.batchNo} ${sku.get(b.productId) ?? ""}/${b.batchNo}`.toLowerCase().includes(ql));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder="Search or scan a batch number" />
        <Link to="/trace/labels" className="btn btn-outline">
          <BarcodeIcon size={18} strokeWidth={1.75} aria-hidden /> Print all labels
        </Link>
      </div>
      <Chips label="Which batches" items={SHOW.map(([k, l]) => [k, l] as [Show, string])} value={show} onChange={(k) => patch({ show: k === "all" ? null : k })} />
      <section className="card">
        <BatchTable key={`${ql}|${show}`} rows={rows} today={d.today} />
      </section>
    </>
  );
}

function BatchTable({ rows, today }: { rows: BatchRow[]; today: string }) {
  const nav = useNavigate();
  const [shown, pager] = usePager(rows);
  return (
    <>
      <Table head={["Product", "Batch", "Expiry", ">Left", ""]} empty="No batches here">
        {shown.map((b) => (
          <ClickRow key={b.id} onOpen={() => nav(`/trace?b=${b.id}`)} label={`${b.productName}, batch ${b.batchNo}`}>
            <td>
              <b>{b.productName}</b>
              <span className="sub">{b.supplierName ?? "Opening stock"}</span>
            </td>
            <td>
              {b.batchNo === NOT_RECORDED ? <span className="text-muted">{NOT_RECORDED}</span> : b.batchNo} {b.status === "stopped" ? <Chip kind="bad">Sale stopped</Chip> : null}
            </td>
            <td>
              <ExpiryChip expiry={b.expiryDate} today={today} />
            </td>
            <td className="r">
              <b>{b.qtyOnHand}</b>
            </td>
            <td className="r">
              <BatchActs b={b} />
            </td>
          </ClickRow>
        ))}
      </Table>
      {pager}
    </>
  );
}

export function BatchActs({ b }: { b: { id: string; batchNo: string; expiryDate: string | null; qtyOnHand: number; productName: string } }) {
  const nav = useNavigate();
  return (
    <Acts>
      <IconAct icon={BarcodeIcon} label={`Print labels of batch ${b.batchNo}`} onClick={() => void nav(`/trace/labels?b=${b.id}`)} />
      <EditAct what={`batch ${b.batchNo}`} onClick={() => editBatchForm(b)} />
      <DeleteAct what={`batch ${b.batchNo} stock`} onClick={() => takeOffShelf(b)} />
    </Acts>
  );
}

/* ------------------------------------------------------------ order more */

function OrderMore() {
  const nav = useNavigate();
  const q = useApi(["purchases", "suggestions", "all"], () => window.api.purchases.suggestions());
  if (!q.data) return <p className="note">{q.error?.message ?? "Loading…"}</p>;
  const groups = new Map<string, OrderSuggestion[]>();
  for (const s of q.data) groups.set(s.supplierId ?? "none", [...(groups.get(s.supplierId ?? "none") ?? []), s]);
  if (!groups.size)
    return (
      <section className="card">
        <Empty title="Nothing is running low">Products show here when they go below their minimum.</Empty>
      </section>
    );
  return [...groups].map(([id, rows]) => (
    <section key={id} className="card" aria-label={rows[0]!.supplierName ?? "No wholesaler yet"}>
      <div className="card-head">
        <h2 className="m-0 text-[15px] font-semibold">{rows[0]!.supplierName ?? "No wholesaler yet"}</h2>
        <Link to={`/purchases/edit?low=${id}`} className="btn btn-primary">
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Make purchase order
        </Link>
      </div>
      <Table head={["Product", ">In stock", ">Minimum", ">Suggested order"]} empty="">
        {rows.map((s) => (
          <ClickRow key={s.productId} onOpen={() => nav(`/inventory/${s.productId}`)} label={s.name}>
            <td>
              <b>{s.name}</b>
              <span className="sub">{s.sku}</span>
            </td>
            <td className="r">
              <b className={s.inStock ? "text-warn" : "text-bad"}>{s.inStock}</b>
            </td>
            <td className="r">{s.minStock}</td>
            <td className="r">
              <b>{s.qty}</b>
            </td>
          </ClickRow>
        ))}
      </Table>
    </section>
  ));
}
