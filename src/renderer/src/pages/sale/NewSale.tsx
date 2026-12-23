import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ClipboardList, Grid2x2, List, Minus, MonitorSmartphone, Pause, Plus, ScanLine, Trash2 } from "lucide-react";
import type { OrderView, PosData, PosProduct, SaleEdit, SaleMethod } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { billTotals, parseScan, pickBatches, priceFor } from "@shared/sale";
import { fefoCompare, isSellable, NOT_RECORDED, type BatchLite } from "@shared/stock";
import { customerForm } from "../../components/CustomerForm";
import { closeDialogs, dialogOpen, openDialog } from "../../components/Dialogs";
import { Chips, Empty, SearchBox, Segment, TYPE_LABEL } from "../../components/Kit";
import { ProductImage } from "../../components/StockUi";
import { toast, toastWithUndo } from "../../components/Toaster";
import { holdCart } from "../../lib/bills";
import { clearCart, EMPTY_CART, getCart, setCart, useCart, type Cart, type CartLine } from "../../lib/cart";
import { queryClient, useApi } from "../../lib/query";
import { productForm } from "../inventory/ProductForm";
import { CreditWho } from "./CreditWho";
import { CustomerScreenModal, OrdersModal } from "./Orders";

export const FOCUS_SEARCH = "surgicoz:focus-search";

const METHODS: [SaleMethod, string][] = [
  ["cash", "Cash"],
  ["jazzcash", "JazzCash"],
  ["bank", "Bank"],
  ["credit", "Credit"],
];

/** New sale (brief §6.2). Also where a saved bill is changed: it keeps its number. */
export function NewSale() {
  const editId = useCart().edit?.id ?? null;
  const q = useApi(["sales", "pos"], () => window.api.sales.pos());
  const e = useApi(["sales", "for-edit", editId], async () => (editId ? window.api.sales.forEdit(editId) : null));
  if (editId && e.error)
    return (
      <section className="card">
        <Empty title={e.error.message}>
          <button type="button" className="btn btn-outline mt-2" onClick={clearCart}>
            Start a new bill
          </button>
        </Empty>
      </section>
    );
  if (!q.data || (editId && e.data?.id !== editId)) return <p className="note">{q.error ? q.error.message : "Loading…"}</p>;
  return <Pos key={editId ?? "new"} data={q.data} edit={editId ? (e.data ?? null) : null} />;
}

const PHOTOS = "surgicoz:sale-photos";

function Pos({ data, edit }: { data: PosData; edit: SaleEdit | null }) {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const search = useRef<HTMLInputElement>(null);
  const cart = useCart();
  const [text, setText] = useState("");
  const [cat, setCat] = useState("");
  const [photos, setPhotos] = useState(() => localStorage.getItem(PHOTOS) !== "list");
  const orders = useApi(["orders", "waiting"], () => window.api.orders.waiting());
  const waiting = orders.data ?? [];
  const [saving, setSaving] = useState(false);
  const today = data.today;
  const taxBp = edit ? edit.taxBp : data.taxBp;

  // A saved bill may be for a deleted customer, or hold products and batches the lists no longer show.
  const customers = useMemo(() => (edit && !data.customers.some((c) => c.id === edit.customerId) ? [...data.customers, { ...edit.customer, balance: 0 }] : data.customers), [data.customers, edit]);
  const walkIn = customers.find((c) => c.isWalkIn) ?? customers[0];
  const customer = customers.find((c) => c.id === cart.customerId) ?? walkIn;
  const ctype = customer?.type ?? "walkin";
  const products = useMemo(() => {
    const m = new Map<string, PosProduct>((edit?.products ?? []).map((p) => [p.id, p]));
    for (const p of data.products) m.set(p.id, p);
    return m;
  }, [data.products, edit]);
  const batchesOf = useMemo(() => {
    const all = new Map<string, BatchLite>((edit?.batches ?? []).map((b) => [b.id, b]));
    for (const b of data.batches) all.set(b.id, b);
    const m = new Map<string, BatchLite[]>();
    for (const b of all.values()) m.set(b.productId, [...(m.get(b.productId) ?? []), b]);
    return m;
  }, [data.batches, edit]);
  /** Units the bill being changed already holds: they stay available to it. */
  const own = useMemo(() => {
    const m = new Map<string, number>();
    for (const l of edit?.lines ?? []) m.set(l.batchId, (m.get(l.batchId) ?? 0) + l.qty);
    return m;
  }, [edit]);
  const canSell = (b: BatchLite) => (isSellable(b, today) ? b.qtyOnHand : 0) + (own.get(b.id) ?? 0);
  const sellable = (pid: string) => (batchesOf.get(pid) ?? []).filter((b) => canSell(b) > 0);
  const stockLeft = (pid: string) => sellable(pid).reduce((s, b) => s + canSell(b), 0);
  const inCart = new Map<string, number>();
  for (const l of cart.lines) inCart.set(l.productId, (inCart.get(l.productId) ?? 0) + l.qty);

  // A changed customer type re-prices every line whose price wasn't typed by hand; credit
  // needs a named customer.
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
    if ((inCart.get(productId) ?? 0) >= stockLeft(productId)) return toast(`No more ${p.name} in stock`, true);
    setCart((c) => {
      const same = c.lines.find((l) => l.productId === productId && l.batchId === batchId);
      if (same) return { ...c, lines: c.lines.map((l) => (l === same ? { ...l, qty: l.qty + 1 } : l)) };
      return { ...c, lines: [...c.lines, { key: crypto.randomUUID(), productId, qty: 1, price: paisaToInput(priceFor(p, ctype)), priceEdited: false, batchId }] };
    });
    setTimeout(() => document.getElementById("cart-lines")?.lastElementChild?.scrollIntoView({ block: "nearest" }), 30);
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

  /** Puts a waiting order on the bill: a held bill exactly as it was, a customer's order at today's prices. */
  function openOrder(o: OrderView) {
    if (cart.lines.length) return toast("Save or hold the bill you are on first", true);
    const held = o.cart ? readCart(o.cart) : null;
    if (held) setCart({ ...held, orderId: o.id, lines: held.lines.filter((l) => products.has(l.productId)) });
    else {
      const c = customers.find((x) => x.id === o.customerId) ?? walkIn;
      const type = c?.type ?? "walkin";
      setCart({
        ...EMPTY_CART,
        customerId: c?.id ?? null,
        lines: o.lines
          .filter((l) => products.has(l.productId))
          .map((l) => ({ key: crypto.randomUUID(), productId: l.productId, qty: l.qty, price: paisaToInput(priceFor(products.get(l.productId)!, type)), priceEdited: false, batchId: null })),
        method: c && !c.isWalkIn ? "credit" : "cash",
        note: o.note,
        orderId: o.id,
      });
    }
    closeDialogs();
    toast(o.source === "hold" ? "The held bill is back" : `Order ${o.number} is on the bill. Check it, then save.`);
  }
  const showOrders = () => openDialog((close) => <OrdersModal onOpen={(o) => openRef.current(o)} onClose={close} />);
  const openRef = useRef(openOrder);
  openRef.current = openOrder;
  // Home's "orders waiting" opens the list.
  useEffect(() => {
    if (sp.get("orders") !== "1") return;
    setSp({}, { replace: true });
    showOrders();
  }, [sp, setSp]);
  const order = waiting.find((o) => o.id === cart.orderId);

  const setLine = (key: string, patch: Partial<CartLine>) => setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const lines = cart.lines;

  // Preview exactly what the save will do: pinned lines first, then earliest expiry first.
  const preview = useMemo(() => {
    const taken = new Map<string, number>();
    const res = new Map<string, { label: string; short: number; maxCost: number; pin: string | null }>();
    // A batch kept from the saved bill gives way when more units are wanted than it has.
    const pinOf = (l: CartLine) => {
      if (!l.batchId || !l.soft) return l.batchId;
      const b = (batchesOf.get(l.productId) ?? []).find((x) => x.id === l.batchId);
      return b && l.qty <= (isSellable(b, today) ? b.qtyOnHand : 0) + (own.get(b.id) ?? 0) ? l.batchId : null;
    };
    const ordered = lines.map((l, i) => ({ l, i, pin: pinOf(l) })).sort((a, b) => Number(!!b.pin) - Number(!!a.pin) || a.i - b.i);
    for (const { l, pin } of ordered) {
      const r = pickBatches(batchesOf.get(l.productId) ?? [], l.qty, today, { pinnedBatchId: pin, taken, own });
      const label = r.picks
        .map((p) => `${p.batch.batchNo === NOT_RECORDED ? "Batch not recorded" : `Batch ${p.batch.batchNo}`}${p.batch.expiryDate ? `, exp ${formatDate(p.batch.expiryDate)}` : ""}${r.picks.length > 1 ? ` (${p.qty})` : ""}`)
        .join("; ");
      res.set(l.key, { label, short: r.short, maxCost: Math.max(0, ...r.picks.map((p) => p.batch.cost)), pin });
    }
    return res;
  }, [lines, batchesOf, own, today]);

  const amounts = lines.map((l) => (parseRupees(l.price || "0") ?? 0) * l.qty);
  const discountP = parseRupees(cart.discount || "0");
  const subtotal = amounts.reduce((a, b) => a + b, 0);
  const totals = discountP !== null && discountP >= 0 && discountP <= subtotal ? billTotals(amounts, discountP, taxBp) : null;
  const advanceP = parseRupees(cart.advance || "0");
  const badPrice = lines.some((l) => parseRupees(l.price || "") === null);
  const shortAny = [...preview.values()].some((p) => p.short > 0);
  const advanceOk = cart.method !== "credit" || (advanceP !== null && advanceP >= 0 && !!totals && advanceP <= totals.total);
  const problem = !lines.length
    ? ""
    : badPrice
      ? "Check the prices"
      : shortAny
        ? `Not enough stock for ${products.get(lines.find((l) => preview.get(l.key)?.short)!.productId)?.name ?? "an item"}`
        : !totals
          ? "Discount can't be more than the subtotal"
          : !advanceOk
            ? "Advance can't be more than the total"
            : "";
  const canSave = lines.length > 0 && !!totals && !badPrice && !shortAny && advanceOk && !saving && !!customer;

  async function save() {
    if (!canSave || !customer) return;
    setSaving(true);
    const was = getCart();
    try {
      const input = {
        customerId: customer.id,
        lines: lines.map((l) => ({ productId: l.productId, qty: String(l.qty), unitPrice: l.price, batchId: preview.get(l.key)?.pin ?? null })),
        discount: cart.discount,
        method: cart.method,
        advance: cart.method === "credit" ? cart.advance : "",
        note: cart.note,
        orderId: cart.orderId,
      };
      const r = cart.edit ? await window.api.sales.update({ ...input, id: cart.edit.id, date: cart.edit.date }) : await window.api.sales.create(input);
      clearCart();
      toast(r.message, false, () => {
        setCart(was);
        nav("/sale");
      });
      nav(`/bills/${r.id}${data.printOnSave && !was.edit ? "?print=1" : ""}`);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  function clear() {
    const was = getCart();
    clearCart();
    if (was.edit) return nav(`/bills/${was.edit.id}`);
    toastWithUndo("Bill cleared", () => setCart(was));
  }

  function chooseCustomer(id: string) {
    if (id === "__new") return customerForm(null, (n) => void pickNewCustomer(n));
    setCart((c) => ({ ...c, customerId: id }));
  }
  /** After adding someone: wait until the list knows them, so the right price is used. */
  async function pickNewCustomer(id: string, method?: SaleMethod) {
    await queryClient.refetchQueries({ queryKey: ["sales", "pos"] });
    setCart((c) => ({ ...c, customerId: id, ...(method ? { method } : {}) }));
  }
  function chooseMethod(m: SaleMethod) {
    if (m === "credit" && customer?.isWalkIn) return openDialog((close) => <CreditWho customers={customers.filter((c) => !c.isWalkIn)} onClose={close} onPick={(id) => void pickNewCustomer(id, "credit")} />);
    setCart((c) => ({ ...c, method: m }));
  }

  // Ctrl+S saves the bill.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (!dialogOpen()) void saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const ql = text.trim().toLowerCase();
  const shown = data.products.filter((p) => (!cat || p.categoryId === cat) && (!ql || `${p.name} ${p.sku}`.toLowerCase().includes(ql)));

  return (
    <div className={`pos ${photos ? "" : "plist"}`}>
      <section aria-label="Products" className="grid min-w-0 gap-3.5">
        <header className="page-head">
          <h1 className="page-title">{edit ? `Edit bill ${edit.invoiceNo}` : "New sale"}</h1>
          <span className="ml-auto flex flex-wrap gap-2.5">
            <button type="button" className="btn btn-outline" onClick={showOrders} data-testid="orders-btn">
              <ClipboardList size={18} strokeWidth={1.75} aria-hidden /> Waiting{waiting.length ? ` (${waiting.length})` : ""}
            </button>
            <button type="button" className="btn btn-outline" onClick={() => openDialog((close) => <CustomerScreenModal customers={customers} current={customer?.id ?? null} onClose={close} />)}>
              <MonitorSmartphone size={18} strokeWidth={1.75} aria-hidden /> Customer screen
            </button>
          </span>
        </header>
        <div className="flex gap-2.5">
          <SearchBox
            id="pos-search"
            ref={search}
            autoFocus
            icon={ScanLine}
            placeholder="Search a product or scan its label (F2)"
            value={text}
            onChange={setText}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onEnter();
              }
            }}
          />
          <button
            type="button"
            className="btn btn-outline"
            title={photos ? "Show as list" : "Show photos"}
            aria-label={photos ? "Show as list" : "Show photos"}
            onClick={() => {
              localStorage.setItem(PHOTOS, photos ? "list" : "photos");
              setPhotos(!photos);
            }}
          >
            {photos ? <List size={18} strokeWidth={1.75} aria-hidden /> : <Grid2x2 size={18} strokeWidth={1.75} aria-hidden />}
          </button>
        </div>
        <Chips label="Categories" value={cat} onChange={setCat} items={[["", "All"], ...data.categories.map((c): [string, string] => [c.id, c.name])]} />
        <ul className="pgrid">
          {shown.map((p) => {
            const all = stockLeft(p.id);
            const n = inCart.get(p.id) ?? 0;
            const left = Math.max(0, all - n);
            const price = priceFor(p, ctype);
            return (
              <li key={p.id}>
                <button type="button" className={`pcard disabled:opacity-45 ${n ? "is-in" : ""}`} disabled={!all} onClick={() => add(p.id)} aria-label={`${p.name}, ${formatRs(price)}, ${left} left`}>
                  {n ? <span className="pcard-qty num">{n}</span> : null}
                  <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} className="pcard-pic" />
                  <span className="pcard-name">{p.name}</span>
                  <span className="pcard-foot">
                    <strong className="num">{formatRs(price)}</strong>
                    <span className={!all || !left ? "text-bad" : left < p.minStock ? "text-warn" : "text-muted"}>{all ? `${left} left` : "Out of stock"}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!shown.length ? (
          <div className="card">
            <Empty title="No product matches">
              <button type="button" className="btn btn-outline mt-2" onClick={() => productForm(null, { name: text.trim() })}>
                <Plus size={18} strokeWidth={1.75} aria-hidden /> Add a new product
              </button>
            </Empty>
          </div>
        ) : null}
      </section>

      <aside aria-label="Bill" className="card cartbox">
        <div className="cartbox-top">
          {edit ? (
            <p className="strip strip-warn m-0">
              <span>Editing {edit.invoiceNo}. Stock and balances are corrected when you save.</span>
            </p>
          ) : null}
          {cart.orderId && !edit ? (
            <p className="m-0 rounded-xl bg-accent-soft px-3 py-2 text-[13.5px] text-accent-ink" role="status">
              {order?.source === "screen" ? `From order ${order.number}. Saving the bill completes the order.` : "This bill was on hold."}
            </p>
          ) : null}
          <div className="flex min-h-11 items-center gap-1">
            <h2 className="m-0 flex-1 text-[18px] font-semibold">Bill</h2>
            {lines.length && !edit ? (
              <button type="button" className="btn btn-ghost" onClick={() => void holdCart()}>
                <Pause size={18} strokeWidth={1.75} aria-hidden /> Hold
              </button>
            ) : null}
            {lines.length || edit ? (
              <button type="button" className="btn btn-ghost btn-del" onClick={clear}>
                {edit ? "Stop editing" : "Clear"}
              </button>
            ) : null}
          </div>
          <label>
            <span className="sr-only">Customer</span>
            <select className="input" aria-label="Customer" value={customer?.id ?? ""} onChange={(e) => chooseCustomer(e.target.value)}>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              <option value="__new">+ Add new customer</option>
            </select>
          </label>
          {customer && !customer.isWalkIn ? (
            <p className="note">
              {customer.type === "hospital" ? "Hospital" : "Pharmacy"} price{customer.type === "person" ? ` (${TYPE_LABEL.person!.toLowerCase()})` : ""}.{" "}
              {customer.balance > 0 ? `Owes ${formatRs(customer.balance)} now.` : customer.balance < 0 ? `Paid ${formatRs(-customer.balance)} in advance.` : "Owes nothing."}
            </p>
          ) : null}
        </div>

        <ul className="cartbox-lines" id="cart-lines" aria-label="Bill lines">
          {lines.length === 0 ? <Empty title="Start the bill">Click a product or scan a label.</Empty> : null}
          {lines.map((l) => {
            const p = products.get(l.productId);
            if (!p) return null;
            const price = parseRupees(l.price || "");
            const pv = preview.get(l.key);
            const below = price !== null && pv !== undefined && price < pv.maxCost;
            const options = sellable(p.id);
            return (
              <li key={l.key} aria-label={p.name}>
                <div className="flex items-start gap-1.5">
                  <b className="flex-1 font-semibold leading-snug">{p.name}</b>
                  <button type="button" className="act act-bad !h-8 !w-8" aria-label={`Remove ${p.name}`} onClick={() => setCart((c) => ({ ...c, lines: c.lines.filter((x) => x.key !== l.key) }))}>
                    <Trash2 size={17} strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="stepper">
                    <button type="button" aria-label={`One less ${p.name}`} onClick={() => setLine(l.key, { qty: Math.max(1, l.qty - 1) })}>
                      <Minus size={15} strokeWidth={2} aria-hidden />
                    </button>
                    <input
                      inputMode="numeric"
                      aria-label={`Quantity of ${p.name}`}
                      value={l.qty}
                      onFocus={(e) => e.target.select()}
                      onChange={(e) => setLine(l.key, { qty: Math.max(1, Math.min(100_000, Number(e.target.value.replace(/\D/g, "")) || 1)) })}
                    />
                    <button type="button" aria-label={`One more ${p.name}`} onClick={() => setLine(l.key, { qty: l.qty + 1 })}>
                      <Plus size={15} strokeWidth={2} aria-hidden />
                    </button>
                  </span>
                  <span className="text-muted">×</span>
                  <input
                    className="input !h-[42px] !w-[88px] text-right"
                    inputMode="decimal"
                    aria-label={`Price of ${p.name}`}
                    aria-invalid={price === null || undefined}
                    value={l.price}
                    onChange={(e) => setLine(l.key, { price: e.target.value, priceEdited: true })}
                  />
                  <b className="num ml-auto whitespace-nowrap">{formatRs((price ?? 0) * l.qty)}</b>
                </div>
                {pv?.short ? <span className="text-[13.5px] font-semibold text-bad">{`Only ${l.qty - pv.short} ${pv.pin ? "in this batch" : "in stock"}`}</span> : null}
                {below ? <span className="text-[13.5px] font-semibold text-bad">Below cost ({formatRs(pv!.maxCost)})</span> : null}
                {p.priceIsEstimate && !l.priceEdited ? <span className="text-[13px] text-warn">The price is an estimate (cost + 15%).</span> : null}
                {options.length > 1 ? (
                  <select className="input !h-[42px] text-[14px]" aria-label={`Batch of ${p.name}`} value={pv?.pin ?? ""} onChange={(e) => setLine(l.key, { batchId: e.target.value || null, soft: false })}>
                    <option value="">Earliest expiry first</option>
                    {options.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.batchNo}
                        {b.expiryDate ? `, expires ${formatDate(b.expiryDate)}` : ""}, {canSell(b)} left
                      </option>
                    ))}
                  </select>
                ) : null}
                {pv && !pv.short && pv.label && (options.length > 1 || options.some((b) => b.expiryDate)) ? <span className="text-[13px] text-muted">{pv.label}</span> : null}
              </li>
            );
          })}
        </ul>

        <div className="cartbox-bot">
          <label className="tot">
            <span>Discount (Rs)</span>
            <input className="input !h-[42px] !w-[120px] text-right" inputMode="decimal" value={cart.discount} placeholder="0" onChange={(e) => setCart((c) => ({ ...c, discount: e.target.value }))} aria-invalid={(!totals && lines.length > 0) || undefined} />
          </label>
          {taxBp ? (
            <div className="tot">
              <span>Sales tax {taxBp / 100}%</span>
              <span className="num">{formatRs(totals?.tax ?? 0)}</span>
            </div>
          ) : null}
          <div className="tot tot-big">
            <span>Total</span>
            <span className="num" data-testid="bill-total">
              {formatRs(totals?.total ?? subtotal)}
            </span>
          </div>
          <Segment label="Paid by" items={METHODS} value={cart.method} onChange={chooseMethod} />
          {cart.method === "credit" ? (
            <label className="tot">
              <span>Advance paid now (Rs)</span>
              <input className="input !h-[42px] !w-[120px] text-right" inputMode="decimal" value={cart.advance} placeholder="0" aria-invalid={!advanceOk || undefined} onChange={(e) => setCart((c) => ({ ...c, advance: e.target.value }))} />
            </label>
          ) : null}
          {cart.edit ? (
            <label className="tot">
              <span>Bill date</span>
              <input
                type="date"
                className="input !h-[42px] !w-[170px]"
                max={today}
                value={cart.edit.date}
                onChange={(e) => {
                  const date = e.target.value || today;
                  setCart((c) => (c.edit ? { ...c, edit: { ...c.edit, date } } : c));
                }}
              />
            </label>
          ) : null}
          {problem ? (
            <span className="text-[14px] font-semibold text-bad" role="alert">
              {problem}
            </span>
          ) : null}
          <button type="button" className="btn btn-accent btn-md w-full" disabled={!canSave} onClick={() => void save()} title="Ctrl+S">
            {saving ? "Saving…" : edit ? "Save changes" : "Save bill"}
          </button>
        </div>
      </aside>
    </div>
  );
}

/** A held bill, as it was saved. Null when it can't be read. */
function readCart(json: string): Cart | null {
  try {
    const c = JSON.parse(json) as Partial<Cart>;
    return Array.isArray(c.lines) ? { ...EMPTY_CART, ...c, edit: null } : null;
  } catch {
    return null;
  }
}
