import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { Copy, FileText, MessageCircle, Plus, Search } from "lucide-react";
import type { CustomerRow } from "@shared/api";
import { daysBetween, formatDate, today } from "@shared/dates";
import { formatRs, parseRupees } from "@shared/money";
import { reminderText, whatsappLink } from "@shared/whatsapp";
import { CustomerFormModal } from "../../components/CustomerForm";
import { Field } from "../../components/Field";
import { PageHead } from "../../components/Layout";
import { Modal } from "../../components/Modal";
import { ActionButton, AgeingBar, Chip, ClickRow, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { errorField, useApi, useSave } from "../../lib/query";

type Filter = "all" | "hospital" | "pharmacy";

/**
 * Customers (brief §6.7): who owes what and for how long. Dialogs live in the URL:
 * ?c=<id> detail, ?customer=new|<id> form, ?pay=<id> receive payment.
 */
export function Customers() {
  const [sp, setSp] = useSearchParams();
  const list = useApi(["customers", "list"], () => window.api.customers.list());
  const settings = useApi(["settings"], () => window.api.settings.get());
  const patch = (p: Record<string, string | null>) => {
    const n = new URLSearchParams(sp);
    for (const [k, v] of Object.entries(p)) {
      if (v === null) n.delete(k);
      else n.set(k, v);
    }
    setSp(n, { replace: true });
  };
  const closeModal = () => patch({ c: null, customer: null, pay: null });

  if (!list.data) {
    return (
      <>
        <PageHead title="Customers" />
        <p className="note">{list.error ? list.error.message : "Loading…"}</p>
      </>
    );
  }

  const live = list.data.filter((c) => !c.isWalkIn);
  const filter: Filter = sp.get("t") === "hospital" || sp.get("t") === "pharmacy" ? (sp.get("t") as Filter) : "all";
  const q = sp.get("q") ?? "";
  const ql = q.trim().toLowerCase();
  const rows = live
    .filter((c) => (filter === "all" || c.type === filter) && (!ql || `${c.name} ${c.location} ${c.phone} ${c.whatsapp}`.toLowerCase().includes(ql)))
    .sort((a, b) => b.pastDue - a.pastDue || b.balance - a.balance || a.name.localeCompare(b.name));
  const toCollect = live.reduce((s, c) => s + Math.max(0, c.balance), 0);
  const pastDue = live.reduce((s, c) => s + c.pastDue, 0);
  const late = live.filter((c) => c.pastDue > 0).length;
  const find = (id: string | null) => live.find((c) => c.id === id);

  let modal: React.ReactNode = null;
  const form = sp.get("customer");
  if (form) {
    const c = form === "new" ? null : find(form);
    if (form === "new" || c) modal = <CustomerFormModal customer={c ?? null} onClose={() => patch({ customer: null })} onSaved={(id) => patch({ customer: null, c: id })} />;
  } else if (find(sp.get("pay"))) {
    modal = <PaymentModal c={find(sp.get("pay"))!} onClose={() => patch({ pay: null })} />;
  } else if (find(sp.get("c"))) {
    const c = find(sp.get("c"))!;
    modal = <DetailModal c={c} business={settings.data?.businessName ?? ""} onClose={closeModal} onEdit={() => patch({ customer: c.id })} onPay={() => patch({ pay: c.id })} />;
  }

  const tile = (label: string, value: React.ReactNode, bad = false) => (
    <div className="kpi">
      <span>{label}</span>
      <b className={bad ? "text-bad" : ""}>{value}</b>
    </div>
  );

  return (
    <>
      <PageHead title="Customers" sub="Who owes what, and for how long.">
        <button type="button" className="btn btn-primary" onClick={() => patch({ customer: "new" })}>
          <Plus size={16} strokeWidth={1.5} aria-hidden /> Add customer
        </button>
      </PageHead>

      <section className="kpis" aria-label="Customers summary">
        {tile("Credit to collect", formatRs(toCollect))}
        {tile("Past due", formatRs(pastDue), pastDue > 0)}
        {tile("Customers late", late)}
      </section>

      <div className="flex flex-wrap items-center gap-2.5">
        <label className="relative block w-[320px]">
          <span className="sr-only">Search customers</span>
          <Search size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input !pl-10" type="search" placeholder="Search name, place or number" value={q} onChange={(e) => patch({ q: e.target.value || null })} />
        </label>
        <nav aria-label="Customer type" className="inline-flex max-w-full flex-wrap overflow-hidden rounded-xl border border-line bg-paper">
          {(
            [
              ["all", "All"],
              ["hospital", "Hospitals"],
              ["pharmacy", "Pharmacies"],
            ] as [Filter, string][]
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => patch({ t: k === "all" ? null : k })}
              aria-current={filter === k ? "page" : undefined}
              className={`inline-flex min-h-11 items-center whitespace-nowrap border-r border-line px-3.5 text-[13px] font-medium last:border-r-0 ${filter === k ? "bg-ink text-on-ink" : "text-muted hover:text-ink"}`}
            >
              {label}
            </button>
          ))}
        </nav>
      </div>

      <section className="card">
        <Table head={["Customer", "Contact", ">Balance", ">Past due", ""]} empty={live.length ? "No customers match" : "No customers yet. Add your first one."}>
          {rows.map((c) => (
            <ClickRow key={c.id} onOpen={() => patch({ c: c.id })} label={c.name}>
              <td>
                <span className="font-medium">{c.name}</span> <Chip>{c.type === "hospital" ? "Hospital" : "Pharmacy"}</Chip>
                {c.location ? <small className="block text-muted">{c.location}</small> : null}
              </td>
              <td className="whitespace-nowrap">
                {c.phone || c.whatsapp || <span className="text-muted">-</span>}
                {c.email ? <small className="block text-muted">{c.email}</small> : null}
              </td>
              <td className="r">{c.balance < 0 ? <span className="text-ok">{formatRs(-c.balance)} in their favour</span> : formatRs(c.balance)}</td>
              <td className={`r ${c.pastDue ? "font-medium text-bad" : "text-muted"}`}>{c.pastDue ? formatRs(c.pastDue) : "None"}</td>
              <td className="r whitespace-nowrap">
                <button type="button" className={c.balance > 0 ? "btn btn-accent" : "btn btn-outline"} disabled={c.balance <= 0} title={c.balance <= 0 ? "Nothing owed" : undefined} onClick={() => patch({ pay: c.id })}>
                  Receive payment
                </button>
              </td>
            </ClickRow>
          ))}
        </Table>
      </section>
      {modal}
    </>
  );
}

function DetailModal({ c, business, onClose, onEdit, onPay }: { c: CustomerRow; business: string; onClose: () => void; onEdit: () => void; onPay: () => void }) {
  const nav = useNavigate();
  const st = useApi(["customers", "statement", c.id], () => window.api.customers.statement(c.id));
  const now = today();
  const wa = whatsappLink(c.whatsapp || c.phone);
  const contact = [c.location, c.phone && `Contact ${c.phone}`, c.whatsapp && `WhatsApp ${c.whatsapp}`, c.email].filter(Boolean).join(" · ");
  const oldest = c.oldest;
  const statement = st.data ?? [];
  const shown = [...statement].reverse().slice(0, 200);

  async function copyReminder() {
    await window.api.app.copy(reminderText({ customer: c.name, business, balance: c.balance, pastDue: c.pastDue }));
    toast("Reminder copied. Paste it in WhatsApp.");
  }

  return (
    <Modal
      title={c.name}
      onClose={onClose}
      wide
      footer={
        <>
          {c.balance === 0 ? (
            <span className="mr-auto">
              <ActionButton label="Delete customer" confirm={`Delete ${c.name}? Their bills stay.`} run={() => window.api.customers.remove(c.id)} onDone={onClose} />
            </span>
          ) : null}
          <button type="button" className="btn btn-outline" onClick={onEdit}>
            Edit
          </button>
          <Link to={`/price-list?for=${c.id}`} className="btn btn-outline">
            <FileText size={16} strokeWidth={1.5} aria-hidden /> Price list
          </Link>
          <button type="button" className="btn btn-outline" disabled={c.balance <= 0} onClick={() => void copyReminder()}>
            <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy WhatsApp reminder
          </button>
          <button type="button" className="btn btn-accent" disabled={c.balance <= 0} onClick={onPay}>
            Receive payment
          </button>
        </>
      }
    >
      <p className="note">
        <Chip>{c.type === "hospital" ? "Hospital" : "Pharmacy"}</Chip> {contact || "No contact details yet."}{" "}
        {wa ? (
          <button type="button" className="inline-flex items-center gap-1 underline underline-offset-4" onClick={() => void window.api.app.openExternal(wa)}>
            <MessageCircle size={14} strokeWidth={1.5} aria-hidden /> Open WhatsApp
          </button>
        ) : null}
      </p>
      <section className="kpis mt-3" aria-label="Account summary">
        <div className="kpi">
          <span>{c.balance < 0 ? "In their favour" : "Balance"}</span>
          <b>{formatRs(Math.abs(c.balance))}</b>
        </div>
        <div className="kpi">
          <span>Past due</span>
          <b className={c.pastDue ? "text-bad" : ""}>{formatRs(c.pastDue)}</b>
        </div>
        <div className="kpi">
          <span>Oldest unpaid</span>
          <b>{oldest ? (oldest.date ? `${daysBetween(oldest.date, now)} days` : "Opening") : "None"}</b>
          <small className="text-muted">{oldest ? `${oldest.invoiceNo}, ${formatRs(oldest.unpaid)} left` : "All clear"}</small>
        </div>
      </section>
      {c.balance > 0 ? (
        <div className="mt-3">
          <AgeingBar a={c.ageing} />
        </div>
      ) : null}
      <div className="-mx-6 mt-3">
        <Table head={["Date", "Entry", ">Bill", ">Paid", ">Balance"]} empty={st.data ? "No bills or payments yet" : "Loading…"}>
          {shown.map((r, i) => {
            const cells = (
              <>
                <td className="whitespace-nowrap text-muted">{r.date ? formatDate(r.date) : "-"}</td>
                <td>{r.entry}</td>
                <td className="r">{r.bill ? formatRs(r.bill) : ""}</td>
                <td className="r text-ok">{r.paid ? formatRs(r.paid) : ""}</td>
                <td className="r">{formatRs(r.balance)}</td>
              </>
            );
            return r.saleId ? (
              <ClickRow key={i} onOpen={() => nav(`/bills/${r.saleId}`)} label={r.entry}>
                {cells}
              </ClickRow>
            ) : (
              <tr key={i}>{cells}</tr>
            );
          })}
        </Table>
      </div>
      {statement.length > shown.length ? <p className="note">Showing the latest {shown.length} entries.</p> : null}
    </Modal>
  );
}

/** Receive a payment. Hospitals may deduct income tax; the total can't pass the balance. */
function PaymentModal({ c, onClose }: { c: CustomerRow; onClose: () => void }) {
  const now = today();
  const hospital = c.type === "hospital";
  const [f, setF] = useState({ amount: "", taxDeducted: "", method: "cash" as "cash" | "jazzcash" | "bank", date: now, note: "" });
  const save = useSave(
    () => window.api.customers.pay({ customerId: c.id, ...f, taxDeducted: hospital ? f.taxDeducted : "" }),
    (r) => {
      toast(r.message);
      onClose();
    },
  );
  const a = parseRupees(f.amount || "0");
  const w = hospital ? parseRupees(f.taxDeducted || "0") : 0;
  const after = a === null || w === null ? null : c.balance - a - w;
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={`Receive payment from ${c.name}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="payin-form" className="btn btn-accent" disabled={save.isPending || c.balance <= 0 || after === null || after < 0 || after === c.balance}>
            {save.isPending ? "Saving…" : "Save payment"}
          </button>
        </>
      }
    >
      <form
        id="payin-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <p className="m-0">
          They owe <b>{formatRs(Math.max(0, c.balance))}</b>
          {c.pastDue ? (
            <>
              , of which <b className="text-bad">{formatRs(c.pastDue)}</b> is past due
            </>
          ) : null}
          .
        </p>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Amount received (Rs)" value={f.amount} onChange={set("amount")} inputMode="decimal" autoComplete="off" invalid={bad === "amount"} required data-autofocus />
          <Field label="Date" type="date" value={f.date} max={now} onChange={set("date")} invalid={bad === "date"} required />
        </div>
        {hospital ? (
          <>
            <Field label="Income tax deducted by hospital (Rs)" value={f.taxDeducted} onChange={set("taxDeducted")} inputMode="decimal" autoComplete="off" invalid={bad === "taxDeducted"} />
            <p className="note m-0">Hospitals can deduct tax before paying. Enter it here so their balance clears and you can claim it.</p>
          </>
        ) : null}
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-1.5 text-[13px] text-muted">Paid by</legend>
          <div className="flex flex-wrap gap-2">
            {(["cash", "jazzcash", "bank"] as const).map((m) => (
              <label key={m} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                <input type="radio" name="method" checked={f.method === m} onChange={() => setF({ ...f, method: m })} />
                {m === "cash" ? "Cash" : m === "jazzcash" ? "JazzCash" : "Bank"}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Note (optional)" value={f.note} onChange={set("note")} maxLength={200} placeholder="e.g. Cheque 004512" />
        <p className="m-0 text-lg" aria-live="polite">
          {after === null ? (
            <span className="text-[14px] text-muted">Enter an amount like 1250 or 20.50</span>
          ) : after < 0 ? (
            <span className="text-bad">That is {formatRs(-after)} more than they owe</span>
          ) : (
            <>
              Balance after <b>{formatRs(after)}</b>
            </>
          )}
        </p>
        {save.error ? <p className="note note-bad">{save.error.message}</p> : null}
      </form>
    </Modal>
  );
}
