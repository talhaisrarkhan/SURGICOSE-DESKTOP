import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, Banknote, CircleCheck, HandCoins, Package, Plus, ShoppingCart, TrendingDown, TrendingUp, Truck } from "lucide-react";
import { formatDate, today } from "@shared/dates";
import { formatRs } from "@shared/money";
import { BarChart } from "../components/BarChart";
import { Field } from "../components/Field";
import { PageHead } from "../components/Layout";
import { Modal } from "../components/Modal";
import { Chip, ClickRow, Table } from "../components/StockUi";
import { toast } from "../components/Toaster";
import { errorField, useApi, useSave } from "../lib/query";

/** Dashboard (brief §6.1): today's numbers, 30 days of sales, today's work, low stock and latest bills. */
export function Dashboard() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const q = useApi(["dashboard", "view"], () => window.api.dashboard.view());
  const d = q.data;
  const expense = sp.get("expense") === "1";

  const head = (
    <PageHead title="Dashboard" sub={formatDate(d?.today ?? today())}>
      <button type="button" className="btn btn-outline" onClick={() => setSp({ expense: "1" }, { replace: true })}>
        <Plus size={16} strokeWidth={1.5} aria-hidden /> Add expense
      </button>
      <Link to="/purchases" className="btn btn-outline">
        <Truck size={16} strokeWidth={1.5} aria-hidden /> Receive stock
      </Link>
      <Link to="/sale" className="btn btn-primary">
        <ShoppingCart size={16} strokeWidth={1.5} aria-hidden /> New sale
      </Link>
    </PageHead>
  );
  if (!d) {
    return (
      <>
        {head}
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      </>
    );
  }
  const loss = d.profitToday < 0;

  return (
    <>
      {head}
      <section className="kpis" aria-label="Today">
        <Tile label="Sales today" icon={Banknote} tone="var(--s1)" value={formatRs(d.salesToday)} sub={`${d.billsToday} bill${d.billsToday === 1 ? "" : "s"}`} />
        <Tile
          label={loss ? "Loss today" : "Profit today"}
          icon={loss ? TrendingDown : TrendingUp}
          tone={loss ? "var(--bad)" : "var(--s3)"}
          value={formatRs(Math.abs(d.profitToday))}
          bad={loss}
          sub={d.expensesToday ? `after ${formatRs(d.expensesToday)} expenses` : "Sold for − bought for"}
        />
        <Tile label="Stock value" icon={Package} tone="var(--s2)" value={formatRs(d.stockValue)} sub={`at cost, ${d.products} products`} />
        <Tile
          label="Credit to collect"
          icon={HandCoins}
          tone="var(--s4)"
          value={formatRs(d.creditToCollect)}
          sub={d.pastDue ? `${formatRs(d.pastDue)} past due` : "Nothing past due"}
          subBad={d.pastDue > 0}
        />
      </section>

      <div className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-3.5">
        <section className="card p-[18px]" aria-labelledby="h-chart">
          <h2 id="h-chart" className="m-0 mb-3 text-[15px] font-semibold">
            Sales, last 30 days
          </h2>
          <BarChart data={d.series} highlight={d.today} label="Sales each day, last 30 days" hrefFor={(day) => `/reports?p=daily&d=${day}`} />
        </section>
        <section className="card" aria-labelledby="h-work">
          <h2 id="h-work" className="card-head m-0">
            Today&apos;s work
          </h2>
          {d.work.length === 0 ? (
            <p className="m-0 flex items-center gap-2 p-[18px] text-ok">
              <CircleCheck size={18} strokeWidth={1.5} aria-hidden /> All clear. Nothing urgent today.
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {d.work.map((w) => (
                <li key={w.title}>
                  <Link to={w.to} className="flex min-h-11 items-start gap-3 px-[18px] py-3 hover:bg-soft">
                    <AlertTriangle size={18} strokeWidth={1.5} aria-hidden className={`mt-0.5 shrink-0 ${w.tone === "bad" ? "text-bad" : "text-warn"}`} />
                    <span>
                      <b className="block text-[14px] font-semibold">{w.title}</b>
                      <small className="text-[13px] text-muted">{w.detail}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3.5">
        <section className="card" aria-labelledby="h-low">
          <h2 id="h-low" className="card-head m-0">
            Low stock
          </h2>
          <Table head={["Item", ">In stock", ">Minimum", ""]} empty="Nothing is below its minimum">
            {d.low.slice(0, 6).map((p) => (
              <tr key={p.id}>
                <td>
                  {p.name} <span className="text-muted">{p.unit}</span>
                </td>
                <td className={`r ${p.inStock === 0 ? "text-bad" : ""}`}>{p.inStock}</td>
                <td className="r text-muted">{p.minStock}</td>
                <td className="r">
                  <Link to={`/purchases?order=${p.id}`} className="btn btn-outline" aria-label={`Order ${p.name}`}>
                    Order
                  </Link>
                </td>
              </tr>
            ))}
          </Table>
          {d.low.length > 6 ? (
            <p className="m-0 px-[18px] py-3 text-[13px]">
              <Link to="/inventory?tab=low" className="underline underline-offset-4">
                See all low stock
              </Link>
            </p>
          ) : null}
        </section>
        <section className="card" aria-labelledby="h-bills">
          <h2 id="h-bills" className="card-head m-0">
            Latest bills
          </h2>
          <Table head={["Bill", "Customer", ">Amount"]} empty="No bills yet">
            {d.latest.map((b) => (
              <ClickRow key={b.id} onOpen={() => nav(`/bills/${b.id}`)} label={`${b.invoiceNo}, ${b.customer}`}>
                <td className="whitespace-nowrap">
                  <span className="font-mono text-[13px]">{b.invoiceNo}</span>
                  <small className="block text-muted">{formatDate(b.date)}</small>
                </td>
                <td>
                  {b.customer} {b.method === "credit" ? <Chip kind="warn">Credit</Chip> : null}
                </td>
                <td className="r">{formatRs(b.total)}</td>
              </ClickRow>
            ))}
          </Table>
        </section>
      </div>
      {expense ? <ExpenseModal onClose={() => setSp({}, { replace: true })} /> : null}
    </>
  );
}

function Tile({ label, icon: Icon, tone, value, sub, bad, subBad }: { label: string; icon: typeof Package; tone: string; value: string; sub: string; bad?: boolean; subBad?: boolean }) {
  return (
    <div className="kpi" style={{ ["--tone" as string]: tone }}>
      <span>
        <i className="kpi-icon" aria-hidden>
          <Icon size={16} strokeWidth={1.5} />
        </i>
        {label}
      </span>
      <b className={bad ? "text-bad" : ""}>{value}</b>
      <small className={subBad ? "!text-bad" : ""}>{sub}</small>
    </div>
  );
}

/** Rent, tea, transport… taken off profit in Reports. */
export function ExpenseModal({ onClose }: { onClose: () => void }) {
  const now = today();
  const [f, setF] = useState({ title: "", amount: "", date: now, method: "cash" as "cash" | "jazzcash" | "bank" });
  const save = useSave(
    () => window.api.expenses.add(f),
    (r) => {
      toast(r.message);
      onClose();
    },
  );
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title="Add expense"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="expense-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save expense"}
          </button>
        </>
      }
    >
      <form
        id="expense-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Field label="What it was for" value={f.title} onChange={set("title")} invalid={bad === "title"} required maxLength={120} placeholder="e.g. Shop rent, tea, transport" />
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Amount (Rs)" value={f.amount} onChange={set("amount")} inputMode="decimal" autoComplete="off" invalid={bad === "amount"} required />
          <Field label="Date" type="date" value={f.date} max={now} onChange={set("date")} invalid={bad === "date"} required />
        </div>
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
        <p className="note m-0">Expenses are taken off profit in Reports.</p>
        {save.error ? <p className="note note-bad">{save.error.message}</p> : null}
      </form>
    </Modal>
  );
}
