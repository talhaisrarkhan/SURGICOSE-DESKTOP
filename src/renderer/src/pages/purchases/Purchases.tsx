import { useSearchParams } from "react-router";
import { Phone, Plus, Trash2, Truck, Undo2 } from "lucide-react";
import type { Ageing, SupplierCard } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { PageHead } from "../../components/Layout";
import { Modal } from "../../components/Modal";
import { ActionButton, Chip, ClickRow, Table } from "../../components/StockUi";
import { useApi } from "../../lib/query";
import { MoneyModal, OrderFormModal, OrderModal, ReturnModal, SupplierFormModal } from "./Forms";

/**
 * Purchases (brief §6.6): wholesalers with what you owe, purchase orders and returns.
 * Dialogs are in the URL (?pay=<id>, ?po=<id>, ?order=<productId>…) so other screens can open them.
 */
export function Purchases() {
  const [sp, setSp] = useSearchParams();
  const q = useApi(["purchases", "view"], () => window.api.purchases.view());
  const open = (k: string, v: string) => setSp({ [k]: v }, { replace: true });
  const close = () => setSp({}, { replace: true });

  const d = q.data;
  if (!d) {
    return (
      <>
        <PageHead title="Purchases" />
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      </>
    );
  }
  const live = d.suppliers.filter((s) => !s.deleted);
  const gone = d.suppliers.filter((s) => s.deleted);
  const owedTotal = d.suppliers.reduce((t, s) => t + Math.max(0, s.owed), 0);
  const over60 = d.suppliers.reduce((t, s) => t + s.ageing.over60, 0);
  const waiting = d.orders.filter((o) => o.status === "ordered").length;
  const find = (id: string | null) => d.suppliers.find((s) => s.id === id);

  let modal: React.ReactNode = null;
  const p = (k: string) => sp.get(k);
  if (p("supplier")) {
    const s = p("supplier") === "new" ? null : find(p("supplier"));
    if (p("supplier") === "new" || s) modal = <SupplierFormModal supplier={s ?? null} onClose={close} />;
  } else if (find(p("pay"))) modal = <MoneyModal kind="pay" supplier={find(p("pay"))!} today={d.today} onClose={close} />;
  else if (find(p("refund"))) modal = <MoneyModal kind="refund" supplier={find(p("refund"))!} today={d.today} onClose={close} />;
  else if (find(p("ret"))) modal = <ReturnModal supplier={find(p("ret"))!} today={d.today} onClose={close} />;
  else if (find(p("del"))) modal = <DeleteModal s={find(p("del"))!} onClose={close} />;
  else if (p("new") || p("order")) modal = <OrderFormModal productId={p("order")} suppliers={d.suppliers} today={d.today} onClose={close} />;
  else if (p("receive") || p("po")) {
    const id = (p("receive") ?? p("po"))!;
    modal = <OrderModal key={id + !!p("receive")} id={id} receive={!!p("receive")} today={d.today} onClose={close} onReceive={() => open("receive", id)} />;
  }

  const tile = (label: string, value: React.ReactNode, bad = false) => (
    <div className="kpi">
      <span>{label}</span>
      <b className={bad ? "text-bad" : ""}>{value}</b>
    </div>
  );

  return (
    <>
      <PageHead title="Purchases">
        <button type="button" className="btn btn-outline" onClick={() => open("supplier", "new")}>
          <Plus size={16} strokeWidth={1.5} aria-hidden /> Add wholesaler
        </button>
        <button type="button" className="btn btn-primary" onClick={() => open("new", "1")}>
          <Truck size={16} strokeWidth={1.5} aria-hidden /> New purchase order
        </button>
      </PageHead>

      <section className="kpis" aria-label="Purchases summary">
        {tile("You owe wholesalers", formatRs(owedTotal))}
        {tile("Owed over 60 days", formatRs(over60), over60 > 0)}
        {tile("Wholesalers", live.length)}
        {tile("Orders waiting", waiting)}
      </section>

      <section aria-labelledby="h-wh" className="grid gap-3">
        <h2 id="h-wh" className="m-0 text-[15px] font-semibold">
          Wholesalers
        </h2>
        {live.length === 0 ? <p className="note">No wholesalers yet. Add the first one.</p> : null}
        <div className="grid grid-cols-[repeat(auto-fill,minmax(340px,1fr))] gap-3.5">
          {live.map((s) => (
            <article key={s.id} className="card flex flex-col gap-3 p-[18px]" aria-label={s.name}>
              <div>
                <h3 className="m-0 text-[15px] font-semibold">{s.name}</h3>
                <p className="m-0 mt-1 text-[13px] text-muted">{s.address || "No address"}</p>
                {s.phone ? (
                  <span className="mt-1 inline-flex items-center gap-1.5 text-[13px] text-muted">
                    <Phone size={13} strokeWidth={1.5} aria-hidden /> {s.phone}
                  </span>
                ) : null}
              </div>
              <div>
                <span className="block text-[12px] text-muted">{s.owed < 0 ? "They owe you" : "You owe"}</span>
                <b className={`text-2xl font-medium tracking-[-0.02em] ${s.owed > 0 ? "text-bad" : s.owed < 0 ? "text-ok" : ""}`}>{formatRs(Math.abs(s.owed))}</b>
                {s.openOrders ? (
                  <span className="ml-2 align-middle">
                    <Chip kind="warn">
                      {s.openOrders} open order{s.openOrders === 1 ? "" : "s"}
                    </Chip>
                  </span>
                ) : null}
              </div>
              {s.owed > 0 ? <AgeingBar a={s.ageing} /> : null}
              <div className="mt-auto flex flex-wrap gap-2">
                <button type="button" className={s.owed > 0 ? "btn btn-accent" : "btn btn-outline"} onClick={() => open("pay", s.id)}>
                  Pay
                </button>
                {s.owed < 0 ? (
                  <button type="button" className="btn btn-outline" onClick={() => open("refund", s.id)}>
                    Record refund
                  </button>
                ) : null}
                <button type="button" className="btn btn-outline" onClick={() => open("ret", s.id)}>
                  <Undo2 size={16} strokeWidth={1.5} aria-hidden /> Return stock
                </button>
                <button type="button" className="btn btn-outline" onClick={() => open("supplier", s.id)}>
                  Edit
                </button>
                <button type="button" className="btn btn-outline" onClick={() => open("del", s.id)} aria-label={`Delete ${s.name}`}>
                  <Trash2 size={16} strokeWidth={1.5} aria-hidden /> Delete
                </button>
              </div>
            </article>
          ))}
        </div>
        {gone.length ? (
          <details className="card">
            <summary className="card-head cursor-pointer text-[14px]">Deleted wholesalers ({gone.length})</summary>
            <ul className="m-0 list-none divide-y divide-line p-0">
              {gone.map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-3 px-[18px] py-2.5">
                  <span className="font-medium">{s.name}</span>
                  <span className="text-[13px] text-muted">{s.owed ? `${s.owed > 0 ? "You owe" : "They owe you"} ${formatRs(Math.abs(s.owed))}` : "Nothing owed"}</span>
                  <span className="ml-auto">
                    <ActionButton run={() => window.api.purchases.restoreSupplier(s.id)} label="Restore" />
                  </span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section className="card" aria-labelledby="h-po">
        <h2 id="h-po" className="card-head m-0">
          Purchase orders
        </h2>
        <Table head={["Order", "Wholesaler", "Date", "Bill no.", ">Items", ">Total", "Status", ""]} empty="No purchase orders yet">
          {d.orders.map((o) => (
            <ClickRow key={o.id} onOpen={() => open("po", o.id)} label={`${o.number}, ${o.supplierName}`}>
              <td className="font-mono text-[13px] whitespace-nowrap">{o.number}</td>
              <td>{o.supplierName}</td>
              <td className="whitespace-nowrap">{formatDate(o.receivedDate ?? o.date)}</td>
              <td className="text-muted">{o.billRef || "-"}</td>
              <td className="r">{o.items}</td>
              <td className="r">{formatRs(o.total)}</td>
              <td>{o.status === "received" ? <Chip kind="ok">Received</Chip> : <Chip kind="warn">Ordered</Chip>}</td>
              <td className="r">
                {o.status === "ordered" ? (
                  <button type="button" className="btn btn-accent" onClick={() => open("receive", o.id)}>
                    Receive
                  </button>
                ) : null}
              </td>
            </ClickRow>
          ))}
        </Table>
      </section>

      <section className="card" aria-labelledby="h-ret">
        <h2 id="h-ret" className="card-head m-0">
          Returned to wholesalers
        </h2>
        <Table head={["Date", "Wholesaler", "Note", ">Units", ">Taken off what you owe"]} empty="Nothing has been sent back yet.">
          {d.returns.map((r) => (
            <tr key={r.id}>
              <td className="whitespace-nowrap">{formatDate(r.date)}</td>
              <td>{r.supplierName}</td>
              <td className="text-muted">{r.note || "-"}</td>
              <td className="r">{r.units}</td>
              <td className="r">{formatRs(r.total)}</td>
            </tr>
          ))}
        </Table>
      </section>
      {modal}
    </>
  );
}

/** What you owe this wholesaler, by how long ago the stock arrived. */
function AgeingBar({ a }: { a: Ageing }) {
  const parts = [
    { label: "0–30 days", v: a.d0to30, color: "var(--ok)" },
    { label: "31–60 days", v: a.d31to60, color: "var(--warn)" },
    { label: "Over 60 days", v: a.over60, color: "var(--bad)" },
  ];
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return null;
  return (
    <div className="grid gap-1.5" aria-label="How old the amount owed is">
      <span className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-soft" aria-hidden>
        {parts
          .filter((p) => p.v > 0)
          .map((p) => (
            <span key={p.label} className="block h-full" style={{ width: `${(p.v / total) * 100}%`, background: p.color }} />
          ))}
      </span>
      <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[12px]">
        {parts.map((p) => (
          <li key={p.label} className={`flex items-center gap-1.5 ${p.v ? "" : "text-muted"}`}>
            <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
            {p.label} <b className="font-semibold">{formatRs(p.v)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DeleteModal({ s, onClose }: { s: SupplierCard; onClose: () => void }) {
  return (
    <Modal
      title={`Delete ${s.name}?`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Keep
          </button>
          <ActionButton run={() => window.api.purchases.deleteSupplier(s.id)} label="Delete wholesaler" className="btn btn-accent" onDone={onClose} />
        </>
      }
    >
      {s.owed > 0 ? <p className="note note-bad">You still owe them {formatRs(s.owed)}. That amount will keep counting until it is paid.</p> : null}
      {s.owed < 0 ? <p className="note note-bad">They still owe you {formatRs(-s.owed)}. Record the refund first if they have paid it back.</p> : null}
      {s.openOrders ? (
        <p className="note note-bad">
          They have {s.openOrders} order{s.openOrders === 1 ? "" : "s"} not yet received.
        </p>
      ) : null}
      <p className="m-0">Their purchase history stays in your records. You can restore them at any time from the deleted list.</p>
    </Modal>
  );
}
