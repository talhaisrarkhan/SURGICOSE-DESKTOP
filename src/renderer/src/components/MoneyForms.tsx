import { useState } from "react";
import type { ExpenseRow, MoneyEntry, SupplierCard } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { deleteExpense, deletePayment, deleteSupplier } from "../lib/people";
import { useApi } from "../lib/query";
import { openDialog } from "./Dialogs";
import { Field } from "./Field";
import { FormModal, Two, useForm } from "./FormModal";
import { PAY_ITEMS, SelectField, type PayMethod } from "./Kit";
import { Modal } from "./Modal";

type Target = { kind: MoneyEntry["kind"]; id: string; name: string; /** Customer: owes you. Wholesaler: you owe. */ balance: number; hospital?: boolean };

const Wait = ({ title, error, onClose }: { title: string; error?: string; onClose: () => void }) => (
  <Modal title={title} onClose={onClose}>
    <p className="note">{error ?? "Loading…"}</p>
  </Modal>
);

/** Receive a payment from a customer. */
export const receivePayment = (customerId: string) => openDialog((close) => <CustomerPay id={customerId} onClose={close} />);
/** Pay a wholesaler, or record money back from one. */
export const paySupplier = (supplierId: string, kind: "supplier" | "refund" = "supplier") => openDialog((close) => <SupplierPay id={supplierId} kind={kind} onClose={close} />);
export const editPayment = (id: string) => openDialog((close) => <EditPay id={id} onClose={close} />);

function CustomerPay({ id, entry, onClose }: { id: string; entry?: MoneyEntry; onClose: () => void }) {
  const q = useApi(["customers", "list"], () => window.api.customers.list());
  const c = q.data?.find((x) => x.id === id);
  if (!q.data) return <Wait title="Payment" error={q.error?.message} onClose={onClose} />;
  return <PayForm to={{ kind: "customer", id, name: c?.name ?? entry?.party ?? "", balance: c?.balance ?? 0, hospital: c?.type === "hospital" || !!entry?.taxDeducted }} entry={entry} onClose={onClose} />;
}
function SupplierPay({ id, kind, entry, onClose }: { id: string; kind: "supplier" | "refund"; entry?: MoneyEntry; onClose: () => void }) {
  const q = useApi(["purchases", "view"], () => window.api.purchases.view());
  const s = q.data?.suppliers.find((x) => x.id === id);
  if (!q.data) return <Wait title="Payment" error={q.error?.message} onClose={onClose} />;
  return <PayForm to={{ kind, id, name: s?.name ?? entry?.party ?? "", balance: s?.owed ?? 0 }} entry={entry} onClose={onClose} />;
}
function EditPay({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useApi(["money", "payments"], () => window.api.money.payments());
  const e = q.data?.find((x) => x.id === id);
  if (!e) return <Wait title="Edit payment" error={q.data ? "This payment was deleted." : q.error?.message} onClose={onClose} />;
  return e.kind === "customer" ? <CustomerPay id={e.partyId} entry={e} onClose={onClose} /> : <SupplierPay id={e.partyId} kind={e.kind} entry={e} onClose={onClose} />;
}

function PayForm({ to, entry, onClose }: { to: Target; entry?: MoneyEntry; onClose: () => void }) {
  const now = today();
  const [f, setF] = useState({
    amount: entry ? paisaToInput(entry.amount) : "",
    taxDeducted: entry?.taxDeducted ? paisaToInput(entry.taxDeducted) : "",
    method: (entry?.method ?? "cash") as PayMethod,
    date: entry?.date ?? now,
    note: entry?.note ?? "",
  });
  const form = useForm(
    () => {
      if (entry) return window.api.money.edit({ id: entry.id, ...f });
      if (to.kind === "customer") return window.api.customers.pay({ customerId: to.id, ...f });
      const { taxDeducted: _, ...v } = f;
      return to.kind === "refund" ? window.api.purchases.refund({ supplierId: to.id, ...v }) : window.api.purchases.pay({ supplierId: to.id, ...v });
    },
    () => onClose(),
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const isCustomer = to.kind === "customer";
  const amount = parseRupees(f.amount || "0") ?? 0;
  const tax = parseRupees(f.taxDeducted || "0") ?? 0;
  const before = to.balance + (entry ? (entry.kind === "refund" ? -entry.amount : entry.amount + entry.taxDeducted) : 0);
  const after = to.kind === "refund" ? before + amount : before - amount - tax;
  const say = (n: number) => (isCustomer ? (n < 0 ? "Paid in advance" : "Owes you") : n < 0 ? "They owe you" : "You owe") + ` ${formatRs(Math.abs(n))}`;
  const full = Math.abs(to.balance);
  return (
    <FormModal
      title={entry ? "Edit payment" : isCustomer ? "Receive payment" : to.kind === "refund" ? "Money back from them" : "Pay wholesaler"}
      sub={`${to.name}. ${say(to.balance)}.`}
      onClose={onClose}
      form={form}
      saveLabel="Save payment"
      onDelete={entry ? { label: "Delete", run: () => deletePayment(entry) } : undefined}
    >
      <Two>
        <Field label="Amount (Rs)" value={f.amount} onChange={set("amount")} inputMode="decimal" autoComplete="off" invalid={form.bad("amount")} required data-autofocus />
        <Field label="Date" type="date" value={f.date} max={now} onChange={set("date")} invalid={form.bad("date")} required />
        <SelectField label="Paid by" value={f.method} onChange={(v) => setF({ ...f, method: v as PayMethod })} items={PAY_ITEMS} />
        {to.hospital ? (
          <Field label="Income tax they deducted (Rs)" value={f.taxDeducted} onChange={set("taxDeducted")} inputMode="decimal" autoComplete="off" invalid={form.bad("taxDeducted")} hint="Clears their balance, but is not money you got." />
        ) : null}
      </Two>
      <Field label="Note" value={f.note} onChange={set("note")} maxLength={200} placeholder="Example: Cheque 004512" />
      <div className="flex flex-wrap items-center gap-3">
        {!entry && to.balance ? (
          <button type="button" className="btn btn-outline" onClick={() => setF({ ...f, amount: paisaToInput(Math.max(0, full - tax)) })}>
            Full amount, {formatRs(full)}
          </button>
        ) : null}
        {amount || tax ? (
          <span aria-live="polite">
            After this: <b>{say(after)}</b>
          </span>
        ) : null}
      </div>
    </FormModal>
  );
}

/** Rent, tea, transport… taken off profit in Reports. */
export const expenseForm = (e?: ExpenseRow) => openDialog((close) => <ExpenseForm e={e} onClose={close} />);

function ExpenseForm({ e, onClose }: { e?: ExpenseRow; onClose: () => void }) {
  const now = today();
  const [f, setF] = useState({ title: e?.title ?? "", amount: e ? paisaToInput(e.amount) : "", date: e?.date ?? now, method: (e?.method ?? "cash") as PayMethod });
  const form = useForm(
    () => (e ? window.api.expenses.edit({ id: e.id, ...f }) : window.api.expenses.add(f)),
    () => onClose(),
  );
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: x.target.value });
  return (
    <FormModal title={e ? "Edit expense" : "Add expense"} onClose={onClose} form={form} saveLabel="Save expense" onDelete={e ? { label: "Delete", run: () => deleteExpense(e) } : undefined}>
      <Field label="What for?" value={f.title} onChange={set("title")} invalid={form.bad("title")} required maxLength={120} placeholder="Rent, fuel, tea…" data-autofocus />
      <Two>
        <Field label="Amount (Rs)" value={f.amount} onChange={set("amount")} inputMode="decimal" autoComplete="off" invalid={form.bad("amount")} required />
        <Field label="Date" type="date" value={f.date} max={now} onChange={set("date")} invalid={form.bad("date")} required />
        <SelectField label="Paid by" value={f.method} onChange={(v) => setF({ ...f, method: v as PayMethod })} items={PAY_ITEMS} />
      </Two>
      <p className="note">Expenses are taken off profit in Reports.</p>
    </FormModal>
  );
}

/** Add or edit a wholesaler. */
export const supplierForm = (s: SupplierCard | null, onSaved?: (id: string) => void) => openDialog((close) => <SupplierForm s={s} onClose={close} onSaved={onSaved} />);

function SupplierForm({ s, onClose, onSaved }: { s: SupplierCard | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState({ name: s?.name ?? "", address: s?.address ?? "", phone: s?.phone ?? "", openingBalance: s?.openingBalance ? paisaToInput(s.openingBalance) : "" });
  const form = useForm(
    () => (s ? window.api.purchases.editSupplier({ id: s.id, ...f }) : window.api.purchases.addSupplier(f)),
    (r) => {
      onClose();
      onSaved?.(r.id);
    },
  );
  const set = (k: keyof typeof f) => (x: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: x.target.value });
  return (
    <FormModal title={s ? "Edit wholesaler" : "Add wholesaler"} onClose={onClose} form={form} saveLabel="Save wholesaler" onDelete={s ? { label: "Delete", run: () => deleteSupplier(s) } : undefined}>
      <Field label="Name" value={f.name} onChange={set("name")} invalid={form.bad("name")} required maxLength={120} data-autofocus />
      <Field label="Address" value={f.address} onChange={set("address")} maxLength={200} />
      <Two>
        <Field label="Phone" value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="03xx-xxxxxxx" maxLength={40} />
        <Field label="Old balance you owe (Rs)" value={f.openingBalance} onChange={set("openingBalance")} inputMode="decimal" autoComplete="off" invalid={form.bad("openingBalance")} hint="From before SURGICOZ. Leave empty if none." />
      </Two>
    </FormModal>
  );
}
