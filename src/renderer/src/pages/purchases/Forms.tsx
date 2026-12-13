import { useMemo, useState } from "react";
import { Minus, Plus, X } from "lucide-react";
import type { PickProduct, PoDetail, ReturnableBatch, SupplierCard } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { Field } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { toast } from "../../components/Toaster";
import { errorField, useApi, useSave } from "../../lib/query";

type Close = { onClose: () => void };

/** Saves, shows the message and closes the modal. */
function useSaveAndClose<O extends { message: string; warn?: boolean }>(fn: () => Promise<O>, onClose: () => void) {
  return useSave(fn, (r) => {
    toast(r.message, r.warn);
    onClose();
  });
}

function ErrorNote({ error }: { error: Error | null }) {
  return error ? (
    <p className="note note-bad" role="alert">
      {error.message}
    </p>
  ) : null;
}

type Method = "cash" | "jazzcash" | "bank";
const METHODS = [
  ["cash", "Cash"],
  ["jazzcash", "JazzCash"],
  ["bank", "Bank"],
] as const;

function MethodPicker({ legend, value, onChange }: { legend: string; value: Method; onChange: (v: Method) => void }) {
  return (
    <fieldset className="m-0 border-0 p-0">
      <legend className="mb-1.5 text-[13px] text-muted">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {METHODS.map(([m, label]) => (
          <label key={m} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
            <input type="radio" name="method" value={m} checked={value === m} onChange={() => onChange(m)} />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/* ----------------------------------------------------------- wholesaler */

export function SupplierFormModal({ supplier: s, onClose }: { supplier: SupplierCard | null } & Close) {
  const [f, setF] = useState({ name: s?.name ?? "", address: s?.address ?? "", phone: s?.phone ?? "", openingBalance: s ? paisaToInput(s.openingBalance) : "0" });
  const save = useSaveAndClose(() => (s ? window.api.purchases.editSupplier({ id: s.id, ...f }) : window.api.purchases.addSupplier(f)), onClose);
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={s ? `Edit ${s.name}` : "Add wholesaler"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="supplier-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <form
        id="supplier-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="Name" value={f.name} onChange={set("name")} invalid={bad === "name"} required maxLength={120} />
        <Field label="Address" value={f.address} onChange={set("address")} maxLength={200} />
        <Field label="Phone" value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={40} />
        <Field label="Owed before you started SURGICOZ (Rs)" value={f.openingBalance} onChange={set("openingBalance")} inputMode="decimal" autoComplete="off" invalid={bad === "openingBalance"} />
        <p className="note">Use a minus sign if they owe you, for example a discount they still have to give.</p>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------- pay, refund */

export function MoneyModal({ kind, supplier: s, today, onClose }: { kind: "pay" | "refund"; supplier: SupplierCard; today: string } & Close) {
  const credit = Math.max(0, -s.owed);
  const [f, setF] = useState({ amount: kind === "refund" ? paisaToInput(credit) : "", date: today, method: "cash" as Method, note: "" });
  const save = useSaveAndClose(() => (kind === "pay" ? window.api.purchases.pay : window.api.purchases.refund)({ supplierId: s.id, ...f }), onClose);
  const bad = errorField(save.error);
  const paisa = parseRupees(f.amount || "0");
  const after = paisa === null ? null : s.owed - paisa;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={kind === "pay" ? `Pay ${s.name}` : `Money back from ${s.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="money-form" className="btn btn-accent" disabled={save.isPending || (kind === "refund" && credit <= 0)}>
            {save.isPending ? "Saving…" : kind === "pay" ? "Save payment" : "Save refund"}
          </button>
        </>
      }
    >
      <form
        id="money-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="m-0">
          {kind === "refund" ? (
            <>
              They owe you <b>{formatRs(credit)}</b>. Record the money they paid back; it counts as money received in your reports.
            </>
          ) : s.owed < 0 ? (
            <>
              They already owe you <b>{formatRs(-s.owed)}</b>. A payment now is an advance.
            </>
          ) : (
            <>
              You owe <b>{formatRs(s.owed)}</b>.
            </>
          )}
        </p>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label={kind === "pay" ? "Amount paid (Rs)" : "Amount received (Rs)"} value={f.amount} onChange={set("amount")} inputMode="decimal" autoComplete="off" invalid={bad === "amount"} required />
          <Field label="Date" type="date" value={f.date} max={today} onChange={set("date")} invalid={bad === "date"} required />
        </div>
        <MethodPicker legend={kind === "pay" ? "Paid by" : "Received by"} value={f.method} onChange={(method) => setF({ ...f, method })} />
        <Field label="Note (optional)" value={f.note} onChange={set("note")} maxLength={200} placeholder={kind === "pay" ? "e.g. Memo 762" : "e.g. Refund for returned stock"} />
        {kind === "pay" ? (
          <p className={`note ${after !== null && after < 0 ? "text-warn" : ""}`} aria-live="polite">
            {after === null
              ? "Enter an amount like 1250 or 20.50"
              : after < 0
                ? `${formatRs(-after)} more than you owe. It stays with them as credit (they will owe you), and their next bill uses it up.`
                : `Still owed after this: ${formatRs(after)}`}
          </p>
        ) : null}
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------ new order */

type OrderLine = { productId: string; qty: string; rate: string };

export function OrderFormModal({ productId, suppliers, today, onClose }: { productId: string | null; suppliers: SupplierCard[]; today: string } & Close) {
  const products = useApi(["purchases", "products"], () => window.api.purchases.products());
  const sugg = useApi(["purchases", "suggestions"], () => window.api.purchases.suggestions());
  if (!products.data || !sugg.data) {
    return (
      <Modal title="New purchase order" onClose={onClose}>
        <p className="note">Loading…</p>
      </Modal>
    );
  }
  const picked = products.data.find((p) => p.id === productId);
  const lines: OrderLine[] = picked
    ? [{ productId: picked.id, qty: String(Math.max(1, picked.minStock * 2)), rate: paisaToInput(picked.cost) }]
    : sugg.data.map((s) => ({ productId: s.productId, qty: String(s.qty), rate: paisaToInput(s.rate) }));
  return <OrderForm products={products.data} suppliers={suppliers.filter((s) => !s.deleted)} initial={lines} prefilledLow={!picked && lines.length > 0} today={today} onClose={onClose} />;
}

function OrderForm({ products, suppliers, initial, prefilledLow, today, onClose }: { products: PickProduct[]; suppliers: SupplierCard[]; initial: OrderLine[]; prefilledLow: boolean; today: string } & Close) {
  const [lines, setLines] = useState(initial);
  const [supplierId, setSupplierId] = useState("");
  const [date, setDate] = useState(today);
  const [pick, setPick] = useState("");
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const amount = (l: OrderLine) => (parseRupees(l.rate || "0") ?? 0) * (Number(l.qty) || 0);
  const total = lines.reduce((t, l) => t + amount(l), 0);
  const set = (i: number, patch: Partial<OrderLine>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const save = useSaveAndClose(() => window.api.purchases.createOrder({ supplierId, date, lines }), onClose);
  const label = (p: PickProduct) => `${p.name} (${p.sku})`;

  function add(text: string) {
    const q = text.trim().toLowerCase();
    if (!q) return;
    const p = products.find((x) => label(x).toLowerCase() === q) ?? products.find((x) => x.sku.toLowerCase() === q);
    if (!p) return toast("Choose an item from the list", true);
    if (lines.some((l) => l.productId === p.id)) return toast(`${p.name} is already on the order`, true);
    setLines((ls) => [...ls, { productId: p.id, qty: String(Math.max(1, p.minStock * 2)), rate: paisaToInput(p.cost) }]);
    setPick("");
  }

  return (
    <Modal
      title="New purchase order"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="mr-auto text-[15px]">
            Total <b>{formatRs(total)}</b>
          </span>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="order-form" className="btn btn-accent" disabled={save.isPending || !lines.length || !suppliers.length}>
            {save.isPending ? "Saving…" : "Save order"}
          </button>
        </>
      }
    >
      <form
        id="order-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {!suppliers.length ? <p className="note note-bad">Add a wholesaler first.</p> : null}
        <div className="grid grid-cols-2 gap-3.5">
          <label className="field">
            <span>Wholesaler</span>
            <select className="input" value={supplierId} onChange={(e) => setSupplierId(e.target.value)} aria-invalid={errorField(save.error) === "supplierId" || undefined}>
              <option value="" disabled>
                Choose a wholesaler
              </option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
          <Field label="Order date" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
        </div>
        {prefilledLow ? <p className="note">Filled with items below their minimum, at twice the minimum. Change or remove any line.</p> : null}

        <div className="table-scroll -mx-6 border-y border-line">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="r">Qty</th>
                <th className="r">Rate (Rs)</th>
                <th className="r">Amount</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {lines.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted">
                    No items yet. Add one below.
                  </td>
                </tr>
              ) : null}
              {lines.map((l, i) => {
                const p = byId.get(l.productId);
                const n = Number(l.qty) || 0;
                return (
                  <tr key={l.productId}>
                    <td>
                      {p?.name} <span className="text-muted">{p?.unit}</span>
                    </td>
                    <td className="r">
                      <span className="inline-flex items-center gap-1">
                        <button type="button" className="icon-btn" aria-label={`Less ${p?.name}`} onClick={() => set(i, { qty: String(Math.max(1, n - 1)) })}>
                          <Minus size={14} strokeWidth={1.5} />
                        </button>
                        <input className="input w-20 text-right" inputMode="numeric" aria-label={`Quantity of ${p?.name}`} value={l.qty} onChange={(e) => set(i, { qty: e.target.value.replace(/\D/g, "") })} />
                        <button type="button" className="icon-btn" aria-label={`More ${p?.name}`} onClick={() => set(i, { qty: String(n + 1) })}>
                          <Plus size={14} strokeWidth={1.5} />
                        </button>
                      </span>
                    </td>
                    <td className="r">
                      <input className="input w-28 text-right" inputMode="decimal" aria-label={`Rate of ${p?.name}`} value={l.rate} onChange={(e) => set(i, { rate: e.target.value })} />
                    </td>
                    <td className="r whitespace-nowrap">{formatRs(amount(l))}</td>
                    <td className="r">
                      <button type="button" className="icon-btn" aria-label={`Remove ${p?.name}`} onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                        <X size={16} strokeWidth={1.5} />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <label className="field">
          <span>Add an item</span>
          <input
            className="input"
            list="po-products"
            value={pick}
            placeholder="Type a name or code"
            onChange={(e) => {
              setPick(e.target.value);
              // Picking from the list fills the full "Name (CODE)" text: add it straight away.
              if (products.some((p) => label(p) === e.target.value)) add(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                add(pick);
              }
            }}
          />
        </label>
        <datalist id="po-products">
          {products.map((p) => (
            <option key={p.id} value={label(p)} />
          ))}
        </datalist>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}

/* --------------------------------------------------------- view, receive */

export function OrderModal({ id, receive, today, onClose, onReceive }: { id: string; receive: boolean; today: string; onReceive: () => void } & Close) {
  const q = useApi(["purchases", "order", id], () => window.api.purchases.order(id));
  if (!q.data) {
    return (
      <Modal title="Purchase order" onClose={onClose}>
        <p className="note">{q.error ? q.error.message : q.data === null ? "This order was not found." : "Loading…"}</p>
      </Modal>
    );
  }
  if (receive && q.data.status === "ordered") return <ReceiveForm po={q.data} today={today} onClose={onClose} />;
  return <OrderView po={q.data} onClose={onClose} onReceive={onReceive} />;
}

function OrderView({ po, onClose, onReceive }: { po: PoDetail; onReceive: () => void } & Close) {
  const received = po.status === "received";
  return (
    <Modal
      title={`${po.number}, ${po.supplierName}`}
      onClose={onClose}
      wide
      footer={
        !received ? (
          <button type="button" className="btn btn-accent" onClick={onReceive}>
            Receive
          </button>
        ) : undefined
      }
    >
      <p className="note">
        Ordered {formatDate(po.date)}
        {received ? `, received ${formatDate(po.receivedDate)}${po.billRef ? `, bill ${po.billRef}` : ""}` : ", not received yet"}.
      </p>
      <div className="table-scroll -mx-6 border-t border-line">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th className="r">Ordered</th>
              {received ? <th className="r">Received</th> : null}
              {received ? <th>Batch</th> : null}
              {received ? <th>Expiry</th> : null}
              <th className="r">Rate</th>
              <th className="r">Amount</th>
            </tr>
          </thead>
          <tbody>
            {po.lines.map((l) => (
              <tr key={l.id}>
                <td>
                  {l.productName} <span className="text-muted">{l.unit}</span>
                </td>
                <td className="r">{l.qtyOrdered}</td>
                {received ? <td className="r">{l.qtyReceived}</td> : null}
                {received ? <td className="font-mono text-[13px]">{l.batch?.batchNo ?? "-"}</td> : null}
                {received ? <td>{l.batch?.expiryDate ? formatDate(l.batch.expiryDate) : "-"}</td> : null}
                <td className="r">{formatRs(l.rate)}</td>
                <td className="r">{formatRs((received ? l.qtyReceived : l.qtyOrdered) * l.rate)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={received ? 6 : 3} className="r font-semibold">
                Total
              </td>
              <td className="r font-semibold">{formatRs(po.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Modal>
  );
}

type RecvRow = { lineId: string; qtyReceived: string; rate: string; batchNo: string; mfgDate: string; expiryDate: string };

function ReceiveForm({ po, today, onClose }: { po: PoDetail; today: string } & Close) {
  const [rows, setRows] = useState<RecvRow[]>(po.lines.map((l) => ({ lineId: l.id, qtyReceived: String(l.qtyOrdered), rate: paisaToInput(l.rate), batchNo: "", mfgDate: "", expiryDate: "" })));
  const [billRef, setBillRef] = useState("");
  const [date, setDate] = useState(today);
  const set = (i: number, patch: Partial<RecvRow>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const total = rows.reduce((t, r) => t + (parseRupees(r.rate || "0") ?? 0) * (Number(r.qtyReceived) || 0), 0);
  const save = useSaveAndClose(() => window.api.purchases.receive({ id: po.id, billRef, date, lines: rows }), onClose);
  // The main process names the bad field as lines.<lineId>.<field> or lines.<index>.<field>.
  const bad = errorField(save.error);
  const isBad = (i: number, f: string) => bad === `lines.${rows[i]!.lineId}.${f}` || bad === `lines.${i}.${f}`;

  return (
    <Modal
      title={`Receive ${po.number}`}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="mr-auto text-[15px]">
            Bill total <b>{formatRs(total)}</b>
          </span>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="receive-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Receive stock"}
          </button>
        </>
      }
    >
      <form
        id="receive-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="note">
          From {po.supplierName}. Leave the batch no. empty if it isn&apos;t on the box; it is saved as &ldquo;{NOT_RECORDED}&rdquo;. Set the quantity to 0 for anything that didn&apos;t arrive.
        </p>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Wholesaler's bill no." value={billRef} onChange={(e) => setBillRef(e.target.value)} placeholder="e.g. Inv. 26396" maxLength={60} />
          <Field label="Date received" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} invalid={bad === "date"} required />
        </div>
        <div className="grid gap-3">
          {po.lines.map((l, i) => {
            const r = rows[i]!;
            const need = l.hasExpiry && Number(r.qtyReceived) > 0;
            return (
              <fieldset key={l.id} className="m-0 grid gap-3 rounded-2xl border border-line p-3.5">
                <legend className="px-1 text-[14px] font-semibold">
                  {l.productName} <span className="font-normal text-muted">{l.unit}, ordered {l.qtyOrdered}</span>
                </legend>
                <div className="grid grid-cols-5 gap-3">
                  <Field label="Qty received" value={r.qtyReceived} inputMode="numeric" invalid={isBad(i, "qtyReceived")} onChange={(e) => set(i, { qtyReceived: e.target.value.replace(/\D/g, "") })} />
                  <Field label="Rate (Rs)" value={r.rate} inputMode="decimal" invalid={isBad(i, "rate")} onChange={(e) => set(i, { rate: e.target.value })} />
                  <Field label="Batch no." value={r.batchNo} placeholder={NOT_RECORDED} invalid={isBad(i, "batchNo")} onChange={(e) => set(i, { batchNo: e.target.value })} className="[&_input]:font-mono" />
                  <Field label={need ? "Made on" : "Made on (optional)"} type="date" max={today} value={r.mfgDate} invalid={isBad(i, "mfgDate")} onChange={(e) => set(i, { mfgDate: e.target.value })} />
                  <Field label={need ? "Expiry" : "Expiry (optional)"} type="date" value={r.expiryDate} invalid={isBad(i, "expiryDate")} onChange={(e) => set(i, { expiryDate: e.target.value })} />
                </div>
              </fieldset>
            );
          })}
        </div>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}

/* ---------------------------------------------------------------- return */

export function ReturnModal({ supplier: s, today, onClose }: { supplier: SupplierCard; today: string } & Close) {
  const q = useApi(["purchases", "returnable", s.id], () => window.api.purchases.returnable(s.id));
  if (!q.data) {
    return (
      <Modal title={`Return stock to ${s.name}`} onClose={onClose}>
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      </Modal>
    );
  }
  return <ReturnForm supplier={s} batches={q.data} today={today} onClose={onClose} />;
}

function ReturnForm({ supplier: s, batches, today, onClose }: { supplier: SupplierCard; batches: ReturnableBatch[]; today: string } & Close) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const total = batches.reduce((t, b) => t + (qty[b.id] ?? 0) * b.cost, 0);
  const after = s.owed - total;
  const set = (b: ReturnableBatch, n: number) => setQty((q) => ({ ...q, [b.id]: Math.max(0, Math.min(b.qtyOnHand, n)) }));
  const save = useSaveAndClose(
    () =>
      window.api.purchases.returnStock({
        supplierId: s.id,
        date,
        note,
        lines: Object.entries(qty)
          .filter(([, n]) => n > 0)
          .map(([batchId, n]) => ({ batchId, qty: String(n) })),
      }),
    onClose,
  );
  const bad = errorField(save.error);
  return (
    <Modal
      title={`Return stock to ${s.name}`}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="mr-auto text-[15px]">
            Taken off <b>{formatRs(total)}</b>
          </span>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="return-form" className="btn btn-accent" disabled={save.isPending || !Object.values(qty).some(Boolean)}>
            {save.isPending ? "Saving…" : "Send back"}
          </button>
        </>
      }
    >
      <form
        id="return-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="note">Only stock that came from {s.name} is listed. Each unit comes off what you owe at the cost you bought it for. The stock leaves your shelf straight away.</p>
        <div className="table-scroll -mx-6 border-y border-line">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Batch</th>
                <th className="r">In stock</th>
                <th className="r">Cost</th>
                <th className="r">Send back</th>
              </tr>
            </thead>
            <tbody>
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-muted">
                    Nothing from {s.name} is in stock.
                  </td>
                </tr>
              ) : null}
              {batches.map((b) => {
                const expired = b.expiryDate !== null && b.expiryDate <= today;
                return (
                  <tr key={b.id}>
                    <td>
                      {b.productName} <span className="text-muted">{b.unit}</span>
                      {b.poNumber ? <small className="block font-mono text-muted">{b.poNumber}</small> : null}
                    </td>
                    <td className="whitespace-nowrap">
                      <span className="font-mono text-[13px]">{b.batchNo}</span>
                      <small className={`block ${expired ? "text-bad" : "text-muted"}`}>
                        {b.expiryDate ? `${expired ? "Expired" : "Exp"} ${formatDate(b.expiryDate)}` : "No expiry"}
                        {b.status === "stopped" ? ", sale stopped" : ""}
                      </small>
                    </td>
                    <td className="r">{b.qtyOnHand}</td>
                    <td className="r whitespace-nowrap">{formatRs(b.cost)}</td>
                    <td className="r">
                      <span className="inline-flex items-center gap-1">
                        <input
                          className="input w-20 text-right"
                          inputMode="numeric"
                          aria-label={`Send back ${b.productName}, batch ${b.batchNo}`}
                          aria-invalid={bad === `qty.${b.id}` || undefined}
                          value={qty[b.id] ?? 0}
                          onChange={(e) => set(b, Number(e.target.value.replace(/\D/g, "")) || 0)}
                        />
                        <button type="button" className="btn btn-outline" onClick={() => set(b, b.qtyOnHand)} aria-label={`All of ${b.productName}, batch ${b.batchNo}`}>
                          All
                        </button>
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Date sent back" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} invalid={bad === "date"} required />
          <Field label="Reason or note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="e.g. Expired, damaged, recall" />
        </div>
        <p className="note" aria-live="polite">
          {total ? (after < 0 ? `After this they will owe you ${formatRs(-after)}.` : `After this you will owe ${formatRs(after)}.`) : s.owed < 0 ? `They owe you ${formatRs(-s.owed)} now.` : `You owe ${formatRs(s.owed)} now.`}
        </p>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
  );
}
