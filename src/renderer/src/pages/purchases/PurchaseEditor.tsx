import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Check, Plus, ScanLine, Trash2 } from "lucide-react";
import type { OrderSuggestion, PickProduct, PoDetail, SupplierCard } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { Field } from "../../components/Field";
import { Empty, Gone, SearchBox, Segment, SelectField, SubHead } from "../../components/Kit";
import { supplierForm } from "../../components/MoneyForms";
import { toast } from "../../components/Toaster";
import { deletePurchase } from "../../lib/purchases";
import { queryClient, useApi } from "../../lib/query";
import { productForm } from "../inventory/ProductForm";

type Line = { productId: string; name: string; qty: string; rate: string; batchNo: string; expiryDate: string };
type Draft = { supplierId: string; billRef: string; date: string; status: "received" | "ordered"; lines: Line[] };
/** A new purchase being typed: kept while the owner looks at another screen. */
let unsaved: Draft | null = null;

const fresh = (p: Partial<Draft> = {}): Draft => ({ supplierId: "", billRef: "", date: today(), status: "received", lines: [], ...p });

function fromOrder(o: PoDetail, arrived: boolean): Draft {
  const here = o.status === "received";
  return {
    supplierId: o.supplierId,
    billRef: o.billRef,
    // The day the stock came in, once it has.
    date: here ? (o.receivedDate ?? o.date) : arrived ? today() : o.date,
    status: here || arrived ? "received" : "ordered",
    lines: o.lines.map((l) => ({
      productId: l.productId,
      name: l.productName,
      qty: String(here ? l.qtyReceived : l.qtyOrdered),
      rate: paisaToInput(l.rate),
      batchNo: l.batch && l.batch.batchNo !== NOT_RECORDED ? l.batch.batchNo : "",
      expiryDate: l.batch?.expiryDate ?? "",
    })),
  };
}

/**
 * A purchase on one page: who from, what came, and the total. New, or changing a saved one.
 * ?arrived=1 receives an order; ?supplier= starts with a wholesaler; ?low=<wholesaler|none>
 * starts an order for what is running low.
 */
export function PurchaseEditor() {
  const { id } = useParams();
  const [sp] = useSearchParams();
  const view = useApi(["purchases", "view"], () => window.api.purchases.view());
  const products = useApi(["purchases", "products"], () => window.api.purchases.products());
  const order = useApi(["purchases", "order", id ?? null], () => (id ? window.api.purchases.order(id) : Promise.resolve(null)));
  const low = sp.get("low");
  const sugg = useApi(["purchases", "suggestions", low], () => (low ? window.api.purchases.suggestions() : Promise.resolve([] as OrderSuggestion[])));
  const start = useRef<Draft | null>(null);

  const err = view.error ?? products.error ?? order.error ?? sugg.error;
  if (id && order.data === null) return <Gone what="This purchase was deleted" back="/purchases" />;
  if (!view.data || !products.data || !sugg.data || (id && !order.data)) return <p className="note">{err?.message ?? "Loading…"}</p>;
  // Worked out once: later refreshes of the lists must not overwrite what is being typed.
  start.current ??= id
    ? fromOrder(order.data!, sp.get("arrived") === "1")
    : low
      ? fresh({
          supplierId: low === "none" ? "" : low,
          status: "ordered",
          lines: sugg.data.filter((s) => (s.supplierId ?? "none") === low).map((s) => ({ productId: s.productId, name: s.name, qty: String(s.qty), rate: paisaToInput(s.rate), batchNo: "", expiryDate: "" })),
        })
      : sp.get("supplier")
        ? fresh({ supplierId: sp.get("supplier")! })
        : (unsaved ?? fresh());
  return <Editor key={id ?? "new"} order={order.data ?? null} initial={start.current} suppliers={view.data.suppliers} products={products.data} />;
}

function Editor({ order: o, initial, suppliers, products }: { order: PoDetail | null; initial: Draft; suppliers: SupplierCard[]; products: PickProduct[] }) {
  const nav = useNavigate();
  const [d, setD] = useState(initial);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState("");
  const find = useRef<HTMLInputElement>(null);
  const here = d.status === "received";
  const wasHere = o?.status === "received";
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));
  const setLine = (pid: string, p: Partial<Line>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.productId === pid ? { ...l, ...p } : l)) }));
  useEffect(() => {
    if (!o) unsaved = d;
  }, [d, o]);

  const ql = q.trim().toLowerCase();
  const hits = ql ? products.filter((p) => `${p.name} ${p.sku}`.toLowerCase().includes(ql)).slice(0, 8) : [];
  const total = d.lines.reduce((s, l) => s + (Number(l.qty) || 0) * (parseRupees(l.rate || "0") ?? 0), 0);

  function add(p: { id: string; name: string; cost: number }) {
    setQ("");
    if (d.lines.some((l) => l.productId === p.id)) toast(`${p.name} is already on this purchase`);
    else setD((x) => ({ ...x, lines: [...x.lines, { productId: p.id, name: p.name, qty: "", rate: paisaToInput(p.cost), batchNo: "", expiryDate: "" }] }));
    setTimeout(() => document.getElementById(`qty-${p.id}`)?.focus(), 30);
  }
  const newProduct = () =>
    productForm(null, {
      name: q.trim(),
      onSaved: (pid) =>
        void queryClient.fetchQuery({ queryKey: ["purchases", "products"], queryFn: () => window.api.purchases.products() }).then((all) => {
          const p = all.find((x) => x.id === pid);
          if (p) add(p);
        }),
    });

  async function save() {
    if (busy) return;
    if (!d.supplierId) {
      setBad("supplierId");
      return toast("Choose the wholesaler", true);
    }
    if (!d.lines.length) {
      find.current?.focus();
      return toast("Add at least one product", true);
    }
    setBusy(true);
    setBad("");
    try {
      const r = await window.api.purchases.save({ id: o?.id, supplierId: d.supplierId, billRef: d.billRef, date: d.date, status: d.status, lines: d.lines.map(({ name: _name, ...l }) => l) });
      toast(r.message, r.warn);
      if (!o) unsaved = null;
      nav(`/purchases/${r.id}`, { replace: true });
    } catch (e) {
      const x = e as Error & { field?: string };
      setBad(x.field ?? "");
      toast(x.message, true);
      setBusy(false);
    }
  }
  const lineBad = (i: number, l: Line, k: string) => bad === `lines.${i}.${k}` || bad === `lines.${l.productId}.${k}` || undefined;
  const cell = (l: Line, i: number, k: "qty" | "rate" | "batchNo" | "expiryDate", width: string, label: string, more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <input
      id={`${k}-${l.productId}`}
      className={`input ${width} ${k === "qty" || k === "rate" ? "text-right" : ""}`}
      aria-label={`${label} of ${l.name}`}
      aria-invalid={lineBad(i, l, k)}
      autoComplete="off"
      value={l[k]}
      onChange={(e) => setLine(l.productId, { [k]: e.target.value })}
      {...more}
    />
  );

  return (
    <>
      <SubHead
        back={o ? `/purchases/${o.id}` : "/purchases"}
        backLabel="Purchases"
        title={o ? `Edit purchase ${o.billRef || o.number}` : "New purchase"}
        sub={wasHere ? "Stock and what you owe are corrected when you save" : here ? "Stock is added to your shelf when you save" : "Saved as an order. Nothing is added to stock yet."}
      />
      <section className="card grid grid-cols-2 gap-3.5 p-5">
        {wasHere ? null : (
          <div className="field">
            <span>Has the stock arrived?</span>
            <Segment
              label="Has the stock arrived?"
              value={d.status}
              onChange={(status) => set({ status })}
              items={[
                ["received", "Yes, it’s here"],
                ["ordered", "No, on the way"],
              ]}
            />
          </div>
        )}
        <SelectField
          label="Wholesaler"
          value={d.supplierId}
          onChange={(v) => (v === "+" ? supplierForm(null, (sid) => set({ supplierId: sid })) : set({ supplierId: v }))}
          items={[["", "Choose…"], ...suppliers.filter((s) => !s.deleted || s.id === d.supplierId).map((s) => [s.id, s.name] as [string, string]), ["+", "+ Add new wholesaler"]]}
        />
        <Field label="Their bill number" value={d.billRef} maxLength={60} onChange={(e) => set({ billRef: e.target.value })} />
        <Field label="Date" type="date" max={today()} value={d.date} invalid={bad === "date"} onChange={(e) => set({ date: e.target.value })} />
      </section>
      <section className="card !overflow-visible">
        <div className="relative z-10 p-5">
          <SearchBox
            ref={find}
            icon={ScanLine}
            value={q}
            onChange={setQ}
            placeholder="Search a product to add it"
            onKeyDown={(e) => {
              if (e.key === "Escape") setQ("");
              if (e.key !== "Enter" || !ql) return;
              e.preventDefault();
              const p = products.find((x) => x.sku.toLowerCase() === ql) ?? hits[0];
              if (p) add(p);
            }}
          />
          {ql ? (
            <div className="drop !left-5 !right-5 !top-[74px]">
              {hits.map((p) => (
                <button key={p.id} type="button" onClick={() => add(p)}>
                  <span className="flex-1">
                    <b>{p.name}</b>
                    <span className="sub">
                      {p.sku}, {p.inStock} in stock
                    </span>
                  </span>
                  <span>{formatRs(p.cost)}</span>
                </button>
              ))}
              <button type="button" onClick={newProduct}>
                <Plus size={18} strokeWidth={1.75} aria-hidden /> <b>Add “{q.trim()}” as a new product</b>
              </button>
            </div>
          ) : null}
        </div>
        {d.lines.length ? (
          <div className="table-scroll">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="r">Quantity</th>
                  <th className="r">Rate</th>
                  {here ? <th>Batch no.</th> : null}
                  {here ? <th>Expiry</th> : null}
                  <th className="r">Amount</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {d.lines.map((l, i) => (
                  <tr key={l.productId}>
                    <td>
                      <b>{l.name}</b>
                    </td>
                    <td className="r">{cell(l, i, "qty", "!w-24", "Quantity", { inputMode: "numeric", placeholder: "0" })}</td>
                    <td className="r">{cell(l, i, "rate", "!w-28", "Rate", { inputMode: "decimal" })}</td>
                    {here ? <td>{cell(l, i, "batchNo", "!w-36", "Batch no.", { placeholder: "On the box", maxLength: 60 })}</td> : null}
                    {here ? <td>{cell(l, i, "expiryDate", "!w-[165px]", "Expiry", { type: "date" })}</td> : null}
                    <td className="r">
                      <b>{formatRs((Number(l.qty) || 0) * (parseRupees(l.rate || "0") ?? 0))}</b>
                    </td>
                    <td className="r">
                      <button type="button" className="act act-bad" aria-label={`Remove ${l.name}`} title="Remove" onClick={() => setD((x) => ({ ...x, lines: x.lines.filter((y) => y.productId !== l.productId) }))}>
                        <Trash2 size={18} strokeWidth={1.75} aria-hidden />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No items yet">Search above to add what you bought.</Empty>
        )}
        <div className="pager flex-wrap">
          <span className="num flex-1 text-[22px] font-semibold" data-testid="purchase-total">
            Total {formatRs(total)}
          </span>
          {o ? (
            <button type="button" className="btn btn-outline btn-del" onClick={() => deletePurchase({ id: o.id, name: o.billRef || o.number, received: !!wasHere }, () => nav("/purchases"))}>
              <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              if (!o) unsaved = null;
              nav(o ? `/purchases/${o.id}` : "/purchases");
            }}
          >
            Cancel
          </button>
          <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void save()}>
            <Check size={18} strokeWidth={1.75} aria-hidden /> {busy ? "Saving…" : wasHere ? "Save changes" : here ? "Save and add to stock" : "Save order"}
          </button>
        </div>
      </section>
    </>
  );
}
