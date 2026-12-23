import { useState } from "react";
import type { LedgerRow, ReturnRow, SupplierReturnRow } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs, paisaToInput } from "@shared/money";
import { refundShare } from "@shared/sale";
import { NOT_RECORDED } from "@shared/stock";
import { getCart, setCart } from "../lib/cart";
import { useApi } from "../lib/query";
import { ask, openDialog } from "./Dialogs";
import { Field } from "./Field";
import { FormModal, Two, useForm } from "./FormModal";
import { PAY_ITEMS, SelectField, type PayMethod } from "./Kit";
import { Modal } from "./Modal";

const Wait = ({ title, error, onClose }: { title: string; error?: string; onClose: () => void }) => (
  <Modal title={title} onClose={onClose}>
    <p className="note">{error ?? "Loading…"}</p>
  </Modal>
);
const pick = (xs: string[]): [string, string][] => xs.map((x) => [x, x]);

export function deleteProduct(p: { id: string; name: string; units: number }, done?: () => void) {
  ask({
    title: `Delete ${p.name}?`,
    text: (
      <>
        {p.units > 0 ? <b>{p.units} still in stock. </b> : null}
        It disappears from the sale screen and inventory. Old bills keep it. You can put it back from Deleted items.
      </>
    ),
    run: () => window.api.inventory.remove(p.id),
    done: () => {
      if (getCart().lines.some((l) => l.productId === p.id)) setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.productId !== p.id) }));
      done?.();
    },
  });
}

/* ------------------------------------------------------------- add stock */

type StockProduct = { id: string; name: string; cost: number; inStock: number };
export const addStockForm = (p: StockProduct) => openDialog((close) => <AddStock p={p} onClose={close} />);

function AddStock({ p, onClose }: { p: StockProduct; onClose: () => void }) {
  const [f, setF] = useState({ qty: "", cost: paisaToInput(p.cost), batchNo: "", expiryDate: "" });
  const form = useForm(
    () => window.api.inventory.addStock({ productId: p.id, ...f }),
    () => onClose(),
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <FormModal title="Add stock" sub={`${p.name}. ${p.inStock} in stock now.`} onClose={onClose} form={form} saveLabel="Add stock">
      <Two>
        <Field label="How many to add" value={f.qty} onChange={set("qty")} inputMode="numeric" autoComplete="off" invalid={form.bad("qty")} required data-autofocus />
        <Field label="Cost of one (Rs)" value={f.cost} onChange={set("cost")} inputMode="decimal" autoComplete="off" invalid={form.bad("cost")} required />
        <Field label="Batch number" value={f.batchNo} onChange={set("batchNo")} placeholder="On the box" autoComplete="off" />
        <Field label="Expiry date" type="date" value={f.expiryDate} onChange={set("expiryDate")} invalid={form.bad("expiryDate")} hint="Leave empty if it doesn't expire" />
      </Two>
      <p className="note">Use this for stock you already have. For stock from a wholesaler, use Purchases so what you owe is right.</p>
    </FormModal>
  );
}

/* --------------------------------------------------------------- batches */

type B = { id: string; batchNo: string; expiryDate: string | null; qtyOnHand: number; productName: string };
export const editBatchForm = (b: B) => openDialog((close) => <EditBatch b={b} onClose={close} />);
export const takeOffShelf = (b: B) => openDialog((close) => <TakeOff b={b} onClose={close} />);

function EditBatch({ b, onClose }: { b: B; onClose: () => void }) {
  const [f, setF] = useState({ batchNo: b.batchNo === NOT_RECORDED ? "" : b.batchNo, expiryDate: b.expiryDate ?? "", counted: String(b.qtyOnHand), why: "Counted" as "Counted" | "Damaged" | "Lost" | "Found" });
  const form = useForm(
    () => window.api.inventory.editBatch({ id: b.id, ...f }),
    () => onClose(),
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <FormModal title="Edit batch" sub={`${b.productName}, ${b.qtyOnHand} left`} onClose={onClose} form={form} onDelete={b.qtyOnHand > 0 ? { label: "Take off shelf", run: () => takeOffShelf(b) } : undefined}>
      <Two>
        <Field label="Batch number" value={f.batchNo} onChange={set("batchNo")} placeholder="On the box" autoComplete="off" data-autofocus />
        <Field label="Expiry date" type="date" value={f.expiryDate} onChange={set("expiryDate")} invalid={form.bad("expiryDate")} />
        <Field label="Counted on the shelf" value={f.counted} onChange={set("counted")} inputMode="numeric" autoComplete="off" invalid={form.bad("counted")} hint="Change this if your count is different" />
        <SelectField label="If different, why?" value={f.why} onChange={(v) => setF({ ...f, why: v as typeof f.why })} items={pick(["Counted", "Damaged", "Lost", "Found"])} />
      </Two>
    </FormModal>
  );
}

function TakeOff({ b, onClose }: { b: B; onClose: () => void }) {
  const [why, setWhy] = useState<"Expired" | "Damaged" | "Lost" | "Counted wrong">("Expired");
  const form = useForm(
    () => window.api.inventory.writeOff({ id: b.id, why }),
    () => onClose(),
  );
  return (
    <FormModal title="Take this batch off the shelf?" sub={`${b.productName}, ${b.qtyOnHand} left`} onClose={onClose} form={form} saveLabel="Take off shelf">
      <SelectField label="Why?" value={why} onChange={(v) => setWhy(v as typeof why)} items={pick(["Expired", "Damaged", "Lost", "Counted wrong"])} />
      <p className="note">All {b.qtyOnHand} are taken out of stock and counted as a loss in Reports. Where it came from stays on record.</p>
    </FormModal>
  );
}

/* --------------------------------------------------------- stock changes */

export const deleteStockChange = (id: string) => ask({ title: "Delete this stock change?", text: "Stock goes back to what it was before it.", run: () => window.api.inventory.deleteStockChange(id) });
export const editStockChange = (r: LedgerRow, product: string) => openDialog((close) => <EditChange r={r} product={product} onClose={close} />);

function EditChange({ r, product, onClose }: { r: LedgerRow; product: string; onClose: () => void }) {
  const now = today();
  const [f, setF] = useState({ qty: String(r.qtyIn - r.qtyOut), day: r.day, note: r.ref || (r.kind === "opening" ? "Opening stock" : "Counted") });
  const form = useForm(
    () => window.api.inventory.editStockChange({ id: r.id, ...f }),
    () => onClose(),
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <FormModal title="Edit stock change" sub={product} onClose={onClose} form={form} onDelete={{ label: "Delete", run: () => deleteStockChange(r.id) }}>
      <Two>
        <Field label="Change in stock" value={f.qty} onChange={set("qty")} autoComplete="off" invalid={form.bad("qty")} hint="Use a minus to take stock out, like -5" data-autofocus />
        <Field label="Date" type="date" value={f.day} max={now} onChange={set("day")} invalid={form.bad("day")} />
      </Two>
      <Field label="Reason" value={f.note} onChange={set("note")} maxLength={120} invalid={form.bad("note")} />
    </FormModal>
  );
}

/* ------------------------------------------------------ customer returns */

export const returnForm = (saleId: string, ret?: ReturnRow) => openDialog((close) => <ReturnItems saleId={saleId} ret={ret} onClose={close} />);
/** Edits a return known only by its id (from a statement or the bill page). */
export const editReturnById = (saleId: string, id: string) => openDialog((close) => <ReturnById saleId={saleId} id={id} onClose={close} />);
export const deleteReturn = (id: string) =>
  ask({ title: "Delete this return?", text: "The items leave your stock again and the money is put back on the bill.", run: () => window.api.sales.deleteReturn(id) });

function ReturnById({ saleId, id, onClose }: { saleId: string; id: string; onClose: () => void }) {
  const bill = useApi(["sales", "bill", saleId], () => window.api.sales.bill(saleId));
  const no = bill.data?.invoiceNo;
  const q = useApi(["sales", "returns", "of", saleId, no ?? ""], async () => (no ? window.api.sales.returns(no) : null));
  const ret = q.data?.find((r) => r.id === id);
  if (!ret) return <Wait title="Edit return" error={q.data ? "This return was deleted." : (q.error ?? bill.error)?.message} onClose={onClose} />;
  return <ReturnItems saleId={saleId} ret={ret} onClose={onClose} />;
}

function ReturnItems({ saleId, ret, onClose }: { saleId: string; ret?: ReturnRow; onClose: () => void }) {
  const q = useApi(["sales", "bill", saleId], () => window.api.sales.bill(saleId));
  const now = today();
  const own = new Map(ret?.lines.map((l) => [l.saleLineId, l]));
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries((ret?.lines ?? []).map((l) => [l.saleLineId, String(l.qty)])));
  const [damaged, setDamaged] = useState<Record<string, boolean>>(Object.fromEntries((ret?.lines ?? []).map((l) => [l.saleLineId, l.damaged])));
  const [f, setF] = useState({ date: ret?.date ?? now, refundMethod: (ret?.refundMethod ?? "cash") as PayMethod, note: ret?.note ?? "" });
  const s = q.data;
  const form = useForm(
    () => {
      const lines = Object.entries(qty)
        .filter(([, n]) => Number(n))
        .map(([saleLineId, n]) => ({ saleLineId, qty: n, damaged: !!damaged[saleLineId] }));
      return ret ? window.api.sales.editReturn({ id: ret.id, lines, ...f }) : window.api.sales.returnItems({ saleId, lines, ...f });
    },
    () => onClose(),
  );
  if (!s) return <Wait title="Return items" error={q.data === null ? "This bill was deleted." : q.error?.message} onClose={onClose} />;
  const lines = s.lines.map((l) => ({ ...l, before: l.returned - (own.get(l.id)?.qty ?? 0) })).filter((l) => l.before < l.qty);
  const refund = lines.reduce((sum, l) => {
    const n = Math.min(Number(qty[l.id]) || 0, l.qty - l.before);
    return n ? sum + refundShare(l.qty * l.unitPrice - l.lineDiscount + l.lineTax, l.qty, l.before, n) : sum;
  }, 0);
  const walkIn = s.customer.isWalkIn;
  return (
    <FormModal
      title={ret ? "Edit return" : "Return items"}
      sub={`Bill ${s.invoiceNo}, ${s.customer.name}`}
      onClose={onClose}
      form={form}
      wide
      saveLabel="Save return"
      disabled={!Object.values(qty).some((n) => Number(n))}
      onDelete={ret ? { label: "Delete", run: () => deleteReturn(ret.id) } : undefined}
      extra={
        <span className="mr-auto text-[15px]">
          {walkIn ? "Give back" : "Off their balance"} <b>{formatRs(refund)}</b>
        </span>
      }
    >
      {lines.length ? (
        <div className="table-scroll -mx-6">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th className="r">Can return</th>
                <th className="r">Coming back</th>
                <th>Condition</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    <b className="font-semibold">{l.name}</b>
                    <span className="sub">
                      {formatRs(l.unitPrice)} each{l.batchNo === NOT_RECORDED ? "" : `, batch ${l.batchNo}`}
                    </span>
                  </td>
                  <td className="r">{l.qty - l.before}</td>
                  <td className="r">
                    <input
                      className="input !w-24 text-right"
                      inputMode="numeric"
                      aria-label={`Return quantity of ${l.name}`}
                      value={qty[l.id] ?? ""}
                      placeholder="0"
                      onChange={(e) => {
                        const n = Math.min(l.qty - l.before, Number(e.target.value.replace(/\D/g, "")) || 0);
                        setQty((m) => ({ ...m, [l.id]: n ? String(n) : "" }));
                      }}
                    />
                  </td>
                  <td>
                    <select className="input" aria-label={`Condition of returned ${l.name}`} value={damaged[l.id] ? "damaged" : "shelf"} onChange={(e) => setDamaged((m) => ({ ...m, [l.id]: e.target.value === "damaged" }))}>
                      <option value="shelf">Back on shelf</option>
                      <option value="damaged">Damaged, write off</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="note">Everything on this bill was already returned.</p>
      )}
      <Two>
        <Field label="Date" type="date" value={f.date} max={now} onChange={(e) => setF({ ...f, date: e.target.value })} invalid={form.bad("date")} />
        {walkIn ? <SelectField label="Money given back by" value={f.refundMethod} onChange={(v) => setF({ ...f, refundMethod: v as PayMethod })} items={PAY_ITEMS} /> : null}
        <Field label="Reason or note" value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Two>
      <p className="note">Good items go back on the shelf, in the same batch. Damaged items are written off and count as a loss. {walkIn ? "" : "The amount is taken off what they owe."}</p>
    </FormModal>
  );
}

/* ------------------------------------------- stock sent back to a wholesaler */

export const sendBackForm = (supplier: { id: string; name: string }, ret?: SupplierReturnRow) => openDialog((close) => <SendBack supplier={supplier} ret={ret} onClose={close} />);
export const deleteSentBack = (id: string) => ask({ title: "Delete this?", text: "The items come back to your stock and you owe for them again.", run: () => window.api.purchases.deleteReturn(id) });

function SendBack({ supplier, ret, onClose }: { supplier: { id: string; name: string }; ret?: SupplierReturnRow; onClose: () => void }) {
  const q = useApi(["purchases", "returnable", supplier.id], () => window.api.purchases.returnable(supplier.id));
  const now = today();
  const own = new Map(ret?.lines.map((l) => [l.batchId, l]));
  const [qty, setQty] = useState<Record<string, string>>(Object.fromEntries((ret?.lines ?? []).map((l) => [l.batchId, String(l.qty)])));
  const [f, setF] = useState({ date: ret?.date ?? now, note: ret?.note ?? "" });
  const form = useForm(
    () => {
      const v = { supplierId: supplier.id, ...f, lines: Object.entries(qty).filter(([, n]) => Number(n)).map(([batchId, n]) => ({ batchId, qty: n })) };
      return ret ? window.api.purchases.editReturn({ id: ret.id, ...v }) : window.api.purchases.returnStock(v);
    },
    () => onClose(),
  );
  if (!q.data) return <Wait title="Send stock back" error={q.error?.message} onClose={onClose} />;
  const rows = q.data.map((b) => ({ id: b.id, name: b.productName, batchNo: b.batchNo, cost: b.cost as number | null, max: b.qtyOnHand + (own.get(b.id)?.qty ?? 0) }));
  // Editing one that took the last units of a batch: that batch is empty now, but these can still be changed.
  for (const l of ret?.lines ?? []) if (!rows.some((r) => r.id === l.batchId)) rows.push({ id: l.batchId, name: l.name, batchNo: "", cost: null, max: l.qty });
  const total = rows.reduce((s, r) => s + (Number(qty[r.id]) || 0) * (r.cost ?? 0), 0);
  return (
    <FormModal
      title={ret ? "Edit stock sent back" : "Send stock back"}
      sub={supplier.name}
      onClose={onClose}
      form={form}
      wide
      disabled={!Object.values(qty).some((n) => Number(n))}
      onDelete={ret ? { label: "Delete", run: () => deleteSentBack(ret.id) } : undefined}
      extra={rows.every((r) => r.cost !== null) ? <span className="mr-auto text-[15px]">Off what you owe <b>{formatRs(total)}</b></span> : undefined}
    >
      {rows.length ? (
        <div className="table-scroll -mx-6">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Batch</th>
                <th className="r">On shelf</th>
                <th className="r">Send back</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b className="font-semibold">{r.name}</b>
                    {r.cost === null ? null : <span className="sub">{formatRs(r.cost)} each</span>}
                  </td>
                  <td>{r.batchNo}</td>
                  <td className="r">{r.max}</td>
                  <td className="r">
                    <input
                      className="input !w-24 text-right"
                      inputMode="numeric"
                      aria-label={`Send back ${r.name}`}
                      placeholder="0"
                      value={qty[r.id] ?? ""}
                      onChange={(e) => {
                        const n = Math.min(r.max, Number(e.target.value.replace(/\D/g, "")) || 0);
                        setQty((m) => ({ ...m, [r.id]: n ? String(n) : "" }));
                      }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="note">No stock from this wholesaler is left.</p>
      )}
      <Two>
        <Field label="Date" type="date" value={f.date} max={now} onChange={(e) => setF({ ...f, date: e.target.value })} invalid={form.bad("date")} />
        <Field label="Reason or note" value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Two>
      <p className="note">What you owe goes down by the cost of these items.</p>
    </FormModal>
  );
}
