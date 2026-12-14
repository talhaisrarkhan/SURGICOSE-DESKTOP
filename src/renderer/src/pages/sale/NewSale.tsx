import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { ClipboardList, Minus, MonitorSmartphone, Plus, ScanLine, Trash2, Undo2 } from "lucide-react";
import type { OrderView, PosData, SaleMethod } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { billTotals, parseScan, pickBatches, priceFor } from "@shared/sale";
import { fefoCompare, isSellable, NOT_RECORDED, type BatchLite } from "@shared/stock";
import { CustomerFormModal } from "../../components/CustomerForm";
import { ProductImage } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { clearCart, setCart, useCart, type CartLine } from "../../lib/cart";
import { useApi } from "../../lib/query";
import { CategoryModal } from "../inventory/CategoryModal";
import { CustomerScreenModal, OrdersModal } from "./Orders";

export const FOCUS_SEARCH = "surgicoz:focus-search";

const METHODS: [SaleMethod, string][] = [
  ["cash", "Cash"],
  ["jazzcash", "JazzCash"],
  ["bank", "Bank"],
  ["credit", "Credit"],
];

/** New sale (brief §6.2). */
export function NewSale() {
  const q = useApi(["sales", "pos"], () => window.api.sales.pos());
  if (!q.data) return <p className="note">{q.error ? q.error.message : "Loading…"}</p>;
  return <Pos data={q.data} />;
}

function Pos({ data }: { data: PosData }) {
  const nav = useNavigate();
  const search = useRef<HTMLInputElement>(null);
  const cart = useCart();
  const [text, setText] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [modal, setModal] = useState<"customer" | "categories" | "orders" | "screen" | null>(null);
  const orders = useApi(["orders", "waiting"], () => window.api.orders.waiting());
  const screen = useApi(["customer-screen"], () => window.api.customerScreen.state());
  const waiting = orders.data ?? [];
  const [saving, setSaving] = useState(false);
  const today = data.today;

  const walkIn = data.customers.find((c) => c.isWalkIn) ?? data.customers[0];
  const customer = data.customers.find((c) => c.id === cart.customerId) ?? walkIn;
  const ctype = customer?.type ?? "walkin";
  const products = useMemo(() => new Map(data.products.map((p) => [p.id, p])), [data.products]);
  const batchesOf = useMemo(() => {
    const m = new Map<string, BatchLite[]>();
    for (const b of data.batches) m.set(b.productId, [...(m.get(b.productId) ?? []), b]);
    return m;
  }, [data.batches]);
  const sellable = (pid: string) => (batchesOf.get(pid) ?? []).filter((b) => isSellable(b, today));
  const stockLeft = (pid: string) => sellable(pid).reduce((s, b) => s + b.qtyOnHand, 0);

  // A changed customer type re-prices every line whose price wasn't typed by hand; credit
  // is only for named customers.
  useEffect(() => {
    setCart((c) => ({
      ...c,
      method: customer?.isWalkIn && c.method === "credit" ? "cash" : c.method,
      lines: c.lines.filter((l) => products.has(l.productId)).map((l) => (l.priceEdited ? l : { ...l, price: paisaToInput(priceFor(products.get(l.productId)!, ctype)) })),
    }));
  }, [ctype, customer?.isWalkIn, products]);

  // F2 (from anywhere in the app) focuses the search box.
  useEffect(() => {
    const focus = () => {
      search.current?.focus();
      search.current?.select();
    };
    window.addEventListener(FOCUS_SEARCH, focus);
    return () => window.removeEventListener(FOCUS_SEARCH, focus);
  }, []);

  function add(productId: string, batchId: string | null = null) {
    const p = products.get(productId);
    if (!p) return;
    if (!stockLeft(productId)) return toast(`${p.name} is out of stock`, true);
    setCart((c) => {
      const same = c.lines.find((l) => l.productId === productId && l.batchId === batchId);
      if (same) return { ...c, lines: c.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)) };
      return { ...c, lines: [...c.lines, { key: crypto.randomUUID(), productId, qty: 1, price: paisaToInput(priceFor(p, ctype)), priceEdited: false, batchId }] };
    });
  }

  /** Enter in the search box (a scanner sends Enter): label, batch no., code, then one name match. */
  function onEnter() {
    const raw = text.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    const done = () => setText("");
    const scan = parseScan(raw);
    // A bare "Not recorded" means nothing; on a label (SKU/BATCH) it is that product's unrecorded stock.
    const batchHits = (pid: string | null, no: string) => data.batches.filter((b) => (pid === null ? b.batchNo !== NOT_RECORDED : b.productId === pid) && b.batchNo.toLowerCase() === no.toLowerCase());
    let hits = scan ? batchHits(data.products.find((p) => p.sku.toLowerCase() === scan.sku.toLowerCase())?.id ?? "-", scan.batchNo) : batchHits(null, raw);
    if (hits.length) {
      const ok = hits.filter((b) => isSellable(b, today));
      if (!ok.length) {
        const b = hits[0]!;
        toast(`Batch ${b.batchNo} can't be sold: ${b.status === "stopped" ? "sale stopped" : "expired"}`, true);
        return done();
      }
      hits = ok;
      if (new Set(hits.map((b) => b.productId)).size === 1) {
        // One batch: pin it. The same batch no. received twice: its earliest expiry. Several
        // unrecorded batches: let earliest-expiry-first choose across the product.
        const pin = hits.length === 1 ? hits[0]! : hits[0]!.batchNo === NOT_RECORDED ? null : [...hits].sort(fefoCompare)[0]!;
        add(hits[0]!.productId, pin?.id ?? null);
        return done();
      }
    }
    const bySku = data.products.find((p) => p.sku.toLowerCase() === lower);
    if (bySku) {
      add(bySku.id);
      return done();
    }
    const byName = data.products.filter((p) => p.name.toLowerCase().includes(lower));
    if (byName.length === 1) {
      add(byName[0]!.id);
      return done();
    }
    toast("No single match. Keep typing.", true);
  }

  /** Puts a customer order on the bill. Prices are today's prices for that customer. */
  function openOrder(o: OrderView) {
    const c = data.customers.find((x) => x.id === o.customerId) ?? walkIn;
    const type = c?.type ?? "walkin";
    const lines = o.lines
      .filter((l) => products.has(l.productId))
      .map((l) => ({ key: crypto.randomUUID(), productId: l.productId, qty: l.qty, price: paisaToInput(priceFor(products.get(l.productId)!, type)), priceEdited: false, batchId: null }));
    setCart({ customerId: c?.id ?? null, lines, discount: "", method: c && !c.isWalkIn ? "credit" : "cash", advance: "", orderId: o.id });
    setModal(null);
    toast(`Order ${o.number} is on the bill. Check it, then save.`);
  }
  const order = waiting.find((o) => o.id === cart.orderId);

  const setLine = (key: string, patch: Partial<CartLine>) => setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const lines = cart.lines;

  // Preview exactly what the save will do: pinned lines first, then earliest expiry first.
  const preview = useMemo(() => {
    const taken = new Map<string, number>();
    const res = new Map<string, { label: string; short: number; maxCost: number }>();
    const ordered = lines.map((l, i) => ({ l, i })).sort((a, b) => Number(!!b.l.batchId) - Number(!!a.l.batchId) || a.i - b.i);
    for (const { l } of ordered) {
      const r = pickBatches(batchesOf.get(l.productId) ?? [], l.qty, today, { pinnedBatchId: l.batchId, taken });
      const label = r.picks
        .map((p) => `${p.batch.batchNo === NOT_RECORDED ? "Batch not recorded" : `Batch ${p.batch.batchNo}`}${p.batch.expiryDate ? `, exp ${formatDate(p.batch.expiryDate)}` : ""}${r.picks.length > 1 ? ` (${p.qty})` : ""}`)
        .join("; ");
      res.set(l.key, { label, short: r.short, maxCost: Math.max(0, ...r.picks.map((p) => p.batch.cost)) });
    }
    return res;
  }, [lines, batchesOf, today]);

  const amounts = lines.map((l) => (parseRupees(l.price || "0") ?? 0) * l.qty);
  const discountP = parseRupees(cart.discount || "0");
  const subtotal = amounts.reduce((a, b) => a + b, 0);
  const totals = discountP !== null && discountP >= 0 && discountP <= subtotal ? billTotals(amounts, discountP, data.taxBp) : null;
  const advanceP = parseRupees(cart.advance || "0");
  const badPrice = lines.some((l) => parseRupees(l.price || "") === null);
  const shortAny = [...preview.values()].some((p) => p.short > 0);
  const advanceOk = cart.method !== "credit" || (advanceP !== null && advanceP >= 0 && !!totals && advanceP <= totals.total);
  const canSave = lines.length > 0 && !!totals && !badPrice && !shortAny && advanceOk && !saving && !!customer;

  async function save() {
    if (!canSave || !customer) return;
    setSaving(true);
    try {
      const r = await window.api.sales.create({
        customerId: customer.id,
        lines: lines.map((l) => ({ productId: l.productId, qty: String(l.qty), unitPrice: l.price, batchId: l.batchId })),
        discount: cart.discount,
        method: cart.method,
        advance: cart.method === "credit" ? cart.advance : "",
        note: "",
        orderId: cart.orderId,
      });
      clearCart();
      toast(r.message);
      nav(`/bills/${r.id}${data.printOnSave ? "?print=1" : ""}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  // Ctrl+S saves the bill.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ql = text.trim().toLowerCase();
  const shown = data.products.filter((p) => (!cat || p.categoryId === cat) && (!ql || `${p.name} ${p.sku}`.toLowerCase().includes(ql)));

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_420px] items-start gap-[18px]">
      <section aria-label="Products" className="grid min-w-0 gap-3.5">
        <h1 className="sr-only">New sale</h1>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={waiting.length ? "btn btn-accent" : "btn btn-outline"} onClick={() => setModal("orders")} data-testid="orders-btn">
            <ClipboardList size={16} strokeWidth={1.5} aria-hidden /> Orders{waiting.length ? ` (${waiting.length} waiting)` : ""}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => setModal("screen")}>
            <MonitorSmartphone size={16} strokeWidth={1.5} aria-hidden /> Customer screen{screen.data?.open ? ": on" : ""}
          </button>
          <button type="button" className="btn btn-outline ml-auto" onClick={() => nav("/returns")}>
            <Undo2 size={16} strokeWidth={1.5} aria-hidden /> Returns
          </button>
        </div>
        <label className="relative block">
          <span className="sr-only">Search name or scan code</span>
          <ScanLine size={18} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input
            id="pos-search"
            ref={search}
            autoFocus
            className="input !pl-10"
            placeholder="Search name or scan code (F2)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onEnter();
              }
            }}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Categories">
          <button type="button" className={`chip-pill ${cat === null ? "is-on" : ""}`} aria-pressed={cat === null} onClick={() => setCat(null)}>
            All
          </button>
          {data.categories.map((c) => (
            <button key={c.id} type="button" className={`chip-pill ${cat === c.id ? "is-on" : ""}`} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
              {c.name}
            </button>
          ))}
          <button type="button" className="chip-pill !border-dashed" onClick={() => setModal("categories")}>
            Categories
          </button>
        </div>
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(172px,1fr))] gap-3 p-0">
          {shown.map((p) => {
            const left = stockLeft(p.id);
            const low = left > 0 && left < p.minStock;
            const price = priceFor(p, ctype);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className="card flex h-full w-full flex-col gap-2 p-3 text-left transition hover:border-ink/30 disabled:cursor-not-allowed disabled:opacity-45"
                  disabled={!left}
                  onClick={() => add(p.id)}
                  aria-label={`${p.name}, ${formatRs(price)}, ${left} left`}
                >
                  <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} className="aspect-[4/3] w-full" />
                  <span className="text-[14px] font-medium leading-snug">
                    {p.name} <span className="font-normal text-muted">{p.unit}</span>
                  </span>
                  <span className="mt-auto flex items-baseline justify-between gap-2 text-[13px]">
                    <b className="font-semibold">{formatRs(price)}</b>
                    <span className={left === 0 ? "text-bad" : low ? "text-warn" : "text-muted"}>{left ? `${left} left` : "Out of stock"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!shown.length ? <p className="note">No product matches. Try a shorter word.</p> : null}
      </section>

      <aside aria-label="Bill" className="card sticky top-5 grid max-h-[calc(100vh-40px)] gap-3.5 overflow-auto p-[18px]">
        <h2 className="m-0 text-[17px] font-semibold">Bill</h2>
        {cart.orderId ? (
          <p className="m-0 rounded-xl bg-accent-soft px-3 py-2 text-[13px] text-accent-ink" role="status">
            {order ? `From order ${order.number}. Saving the bill completes the order.` : "From a customer order."}
          </p>
        ) : null}
        <label className="field">
          <span>Customer</span>
          <select
            className="input"
            value={customer?.id ?? ""}
            onChange={(e) => (e.target.value === "__new" ? setModal("customer") : setCart((c) => ({ ...c, customerId: e.target.value })))}
          >
            {data.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.isWalkIn ? "" : c.type === "hospital" ? " (hospital)" : " (pharmacy)"}
              </option>
            ))}
            <option value="__new">+ Add new customer</option>
          </select>
        </label>

        {lines.length === 0 ? (
          <p className="note rounded-2xl border border-dashed border-line p-5 text-center">Click a product or scan a label to start the bill.</p>
        ) : (
          <ul className="m-0 grid list-none gap-2.5 p-0" aria-label="Bill lines">
            {lines.map((l) => {
              const p = products.get(l.productId);
              if (!p) return null;
              const price = parseRupees(l.price || "");
              const pv = preview.get(l.key);
              const below = price !== null && pv !== undefined && price < pv.maxCost;
              const options = sellable(p.id);
              return (
                <li key={l.key} className="grid gap-2 rounded-2xl border border-line p-3" aria-label={p.name}>
                  <div className="flex items-start gap-2">
                    <span className="flex-1 text-[14px] font-medium leading-snug">
                      {p.name} <span className="font-normal text-muted">{p.unit}</span>
                    </span>
                    <button type="button" className="icon-btn -mr-1 -mt-1" aria-label={`Remove ${p.name}`} onClick={() => setCart((c) => ({ ...c, lines: c.lines.filter((x) => x.key !== l.key) }))}>
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1">
                      <button type="button" className="icon-btn" aria-label={`One less ${p.name}`} onClick={() => setLine(l.key, { qty: Math.max(1, l.qty - 1) })}>
                        <Minus size={14} strokeWidth={1.5} />
                      </button>
                      <input
                        className="input w-16 text-center"
                        inputMode="numeric"
                        aria-label={`Quantity of ${p.name}`}
                        value={l.qty}
                        onChange={(e) => setLine(l.key, { qty: Math.max(1, Math.min(100_000, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                      />
                      <button type="button" className="icon-btn" aria-label={`One more ${p.name}`} onClick={() => setLine(l.key, { qty: l.qty + 1 })}>
                        <Plus size={14} strokeWidth={1.5} />
                      </button>
                    </span>
                    <span className="text-[13px] text-muted">×</span>
                    <input
                      className="input w-24 text-right"
                      inputMode="decimal"
                      aria-label={`Price of ${p.name}`}
                      aria-invalid={price === null || undefined}
                      value={l.price}
                      onChange={(e) => setLine(l.key, { price: e.target.value, priceEdited: true })}
                    />
                    <b className="ml-auto text-[14px]">{formatRs((price ?? 0) * l.qty)}</b>
                  </div>
                  {below ? <span className="chip chip-bad w-fit">Below cost ({formatRs(pv!.maxCost)})</span> : null}
                  {p.priceIsEstimate && !l.priceEdited ? <span className="text-[12px] text-warn">The sale price is an estimate (cost + 15%).</span> : null}
                  {options.length > 1 ? (
                    <label className="field">
                      <span className="sr-only">Batch for {p.name}</span>
                      <select className="input" value={l.batchId ?? ""} onChange={(e) => setLine(l.key, { batchId: e.target.value || null })}>
                        <option value="">Earliest expiry first (automatic)</option>
                        {options.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.batchNo}
                            {b.expiryDate ? `, exp ${formatDate(b.expiryDate)}` : ""}, {b.qtyOnHand} left
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  <span className={`text-[12px] ${pv?.short ? "text-bad" : "text-muted"}`}>{pv?.short ? `Only ${l.qty - pv.short} can be sold${l.batchId ? " from this batch" : ""}` : pv?.label}</span>
                </li>
              );
            })}
          </ul>
        )}

        <div className="grid gap-2 border-t border-line pt-3 text-[14px]">
          <Row label="Subtotal" value={formatRs(subtotal)} />
          <label className="flex items-center justify-between gap-3">
            <span>Discount (Rs)</span>
            <input className="input w-28 text-right" inputMode="decimal" value={cart.discount} placeholder="0" onChange={(e) => setCart((c) => ({ ...c, discount: e.target.value }))} aria-invalid={(!totals && lines.length > 0) || undefined} />
          </label>
          {!totals && lines.length ? <span className="text-[12px] text-bad">The discount must be between 0 and the subtotal</span> : null}
          {data.taxBp ? <Row label={`Sales tax ${data.taxBp / 100}%`} value={formatRs(totals?.tax ?? 0)} /> : null}
          <Row label="Total" value={formatRs(totals?.total ?? 0)} strong />
        </div>

        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1.5 text-[13px] text-muted">Paid by</legend>
          <div className="grid grid-cols-4 gap-1.5">
            {METHODS.filter(([m]) => m !== "credit" || !customer?.isWalkIn).map(([m, label]) => (
              <label key={m} className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-line text-[13px] has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent">
                <input type="radio" className="sr-only" name="method" value={m} checked={cart.method === m} onChange={() => setCart((c) => ({ ...c, method: m }))} />
                {label}
              </label>
            ))}
          </div>
          {customer?.isWalkIn ? <p className="note mt-1.5">Walk-in customers can&apos;t buy on credit.</p> : null}
        </fieldset>
        {cart.method === "credit" ? (
          <label className="flex items-center justify-between gap-3 text-[14px]">
            <span>Advance received now (Rs)</span>
            <input className="input w-28 text-right" inputMode="decimal" value={cart.advance} placeholder="0" aria-invalid={!advanceOk || undefined} onChange={(e) => setCart((c) => ({ ...c, advance: e.target.value }))} />
          </label>
        ) : null}

        <button type="button" className="btn btn-accent btn-md w-full" disabled={!canSave} onClick={() => void save()} title="Ctrl+S">
          {saving ? "Saving…" : `Save bill${totals?.total ? `, ${formatRs(totals.total)}` : ""}`}
        </button>
        {lines.length ? (
          <button type="button" className="btn btn-outline w-full" onClick={clearCart}>
            Clear bill
          </button>
        ) : null}
      </aside>

      {modal === "customer" ? (
        <CustomerFormModal
          customer={null}
          onClose={() => setModal(null)}
          onSaved={(id) => {
            setModal(null);
            setCart((c) => ({ ...c, customerId: id }));
          }}
        />
      ) : null}
      {modal === "categories" ? <CategoryModal onClose={() => setModal(null)} /> : null}
      {modal === "orders" ? <OrdersModal orders={waiting} hasBill={lines.length > 0} onOpen={openOrder} onClose={() => setModal(null)} /> : null}
      {modal === "screen" ? <CustomerScreenModal customers={data.customers} current={customer?.id ?? null} state={screen.data ?? { open: false, customerId: null }} onClose={() => setModal(null)} /> : null}
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex items-center justify-between ${strong ? "text-[17px] font-semibold" : ""}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
