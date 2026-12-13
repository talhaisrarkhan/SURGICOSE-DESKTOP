import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AlertTriangle, CircleCheck, Copy, FileSpreadsheet, Printer } from "lucide-react";
import { addDays, formatDate, formatDmy, isIsoDay, parseDmy, today, type IsoDay } from "@shared/dates";
import { formatRs, type Paisa } from "@shared/money";
import { METHOD_SERIES, PERIODS, whatsappReport, type Breakdown, type PeriodKind, type Report } from "@shared/report";
import { BarChart } from "../../components/BarChart";
import { PageHead } from "../../components/Layout";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

type Tab = "summary" | "items" | "customers" | "bills";
const TABS: [Tab, string][] = [
  ["summary", "Summary"],
  ["items", "Items"],
  ["customers", "Customers"],
  ["bills", "Bills"],
];

/** Reports (brief §6.10). ?p=daily|7|30|90, ?d=<end day>, ?tab=… */
export function Reports() {
  const [sp, setSp] = useSearchParams();
  const now = today();
  const kind: PeriodKind = PERIODS.some(([k]) => k === sp.get("p")) ? (sp.get("p") as PeriodKind) : "30";
  const dq = sp.get("d");
  const end = dq && isIsoDay(dq) && dq <= now ? dq : now;
  const tab: Tab = TABS.some(([k]) => k === sp.get("tab")) ? (sp.get("tab") as Tab) : "summary";
  const q = useApi(["reports", kind, end], () => window.api.reports.get({ kind, end }));
  const r = q.data;

  const go = (o: { p?: PeriodKind; d?: string | null; tab?: Tab }) => {
    const u = new URLSearchParams();
    const p = o.p ?? kind;
    if (p !== "30") u.set("p", p);
    const d = o.d === undefined ? (p === "daily" ? end : null) : o.d;
    if (d && d !== now) u.set("d", d);
    const t = o.tab ?? tab;
    if (t !== "summary") u.set("tab", t);
    setSp(u);
  };
  const link = (d: string) => `/reports?p=daily${d !== now ? `&d=${d}` : ""}`;

  async function copy() {
    if (!r) return;
    await window.api.app.copy(whatsappReport({ business: r.business, period: `${kind === "daily" ? "Daily report" : `${kind}-day report`}: ${r.periodText}`, s: r.summary, items: r.items, creditToCollect: r.creditToCollect }));
    toast("Report copied. Paste it in WhatsApp.");
  }
  async function excel() {
    try {
      const x = await window.api.reports.excel({ kind, end });
      if (x) toast(`Saved ${x.path}`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  async function print() {
    try {
      const x = await window.api.print.page({ silent: false });
      if (x) toast(x.message);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  return (
    <>
      <div className="no-print">
        <PageHead title="Reports" sub={r?.periodText}>
          <button type="button" className="btn btn-outline" disabled={!r} onClick={() => void print()}>
            <Printer size={16} strokeWidth={1.5} aria-hidden /> Print report
          </button>
          <button type="button" className="btn btn-outline" disabled={!r} onClick={() => void copy()}>
            <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy for WhatsApp
          </button>
          <button type="button" className="btn btn-primary" disabled={!r} onClick={() => void excel()}>
            <FileSpreadsheet size={16} strokeWidth={1.5} aria-hidden /> Export to Excel
          </button>
        </PageHead>
      </div>

      <div className="flex flex-wrap items-end gap-3 no-print">
        <Segmented label="Period" items={PERIODS} current={kind} onPick={(k) => go({ p: k as PeriodKind, d: k === "daily" ? now : null })} />
        {kind === "daily" ? <DayPicker key={end} day={end} today={now} go={(d) => go({ d })} /> : null}
      </div>
      <Segmented label="Report sections" items={TABS} current={tab} onPick={(k) => go({ tab: k as Tab })} className="no-print" />

      {!r ? (
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      ) : (
        <>
          <div className="grid gap-3.5 print:hidden">
            {tab === "summary" ? <Summary r={r} link={link} seeAll={`/reports?${new URLSearchParams({ ...(kind !== "30" ? { p: kind } : {}), ...(end !== now ? { d: end } : {}), tab: "items" })}`} /> : null}
            {tab === "items" ? <Items r={r} /> : null}
            {tab === "customers" ? <Customers r={r} /> : null}
            {tab === "bills" ? (
              <>
                <Bills r={r} />
                <Money r={r} />
              </>
            ) : null}
          </div>

          {/* Print: all four sections, no buttons or charts (brief §6.10). */}
          <div className="hidden print:block">
            <h1 className="m-0 text-2xl font-semibold">{r.business}</h1>
            <p className="m-0 mb-4">
              {kind === "daily" ? "Daily report" : `${kind}-day report`}: {r.periodText}
            </p>
            <h2 className="mt-4 text-lg">Summary</h2>
            <Summary r={r} print />
            <h2 className="mt-6 text-lg">Items sold</h2>
            <Items r={r} />
            <h2 className="mt-6 text-lg">Customers</h2>
            <Customers r={r} print />
            <h2 className="mt-6 text-lg">Bills</h2>
            <Bills r={r} />
            <p className="mt-6 text-[12px] text-muted">Printed {formatDate(now)} from SURGICOZ</p>
          </div>
        </>
      )}
    </>
  );
}

/** A row of tab buttons; the current one is filled. */
function Segmented({ label, items, current, onPick, className = "" }: { label: string; items: [string, string][]; current: string; onPick: (k: string) => void; className?: string }) {
  return (
    <nav aria-label={label} className={`inline-flex max-w-full flex-wrap self-start overflow-hidden rounded-xl border border-line bg-paper ${className}`}>
      {items.map(([k, l]) => (
        <button
          key={k}
          type="button"
          onClick={() => onPick(k)}
          aria-current={current === k ? "page" : undefined}
          className={`inline-flex min-h-11 items-center whitespace-nowrap border-r border-line px-3.5 text-[13px] font-medium last:border-r-0 ${current === k ? "bg-ink text-on-ink" : "text-muted hover:text-ink"}`}
        >
          {l}
        </button>
      ))}
    </nav>
  );
}

/** Daily report day: dd/mm/yyyy, with Previous / Next / Today; never past today. */
function DayPicker({ day, today: now, go }: { day: IsoDay; today: IsoDay; go: (d: IsoDay) => void }) {
  const [text, setText] = useState(formatDmy(day));
  const to = (d: IsoDay) => go(d > now ? now : d);
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const d = parseDmy(text);
        if (!d) return toast("Enter the date as dd/mm/yyyy", true);
        if (d > now) return toast("That day hasn't come yet", true);
        to(d);
      }}
    >
      <label className="field w-[150px]">
        <span className="text-[13px] text-muted">Day (dd/mm/yyyy)</span>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" placeholder="dd/mm/yyyy" />
      </label>
      <button type="submit" className="btn btn-outline">
        Show
      </button>
      <button type="button" className="btn btn-outline" onClick={() => to(addDays(day, -1))}>
        Previous
      </button>
      <button type="button" className="btn btn-outline" onClick={() => to(addDays(day, 1))} disabled={day >= now}>
        Next
      </button>
      <button type="button" className="btn btn-outline" onClick={() => to(now)} disabled={day === now}>
        Today
      </button>
    </form>
  );
}

function Box({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "bad" }) {
  return (
    <div className={`rounded-[20px] border p-4 ${tone === "ok" ? "border-ok/40 bg-ok/5" : tone === "bad" ? "border-bad/40 bg-bad-soft" : "border-line"}`}>
      <span className="block text-[13px] text-muted">{label}</span>
      <b className={`block text-[clamp(18px,2vw,26px)] font-semibold leading-tight ${tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : ""}`}>{value}</b>
      {sub ? <small className="text-[12px] text-muted">{sub}</small> : null}
    </div>
  );
}

const Op = ({ c }: { c: string }) => (
  <span className="self-center text-xl text-muted" aria-hidden>
    {c}
  </span>
);

function Summary({ r, print, link, seeAll }: { r: Report; print?: boolean; link?: (d: string) => string; seeAll?: string }) {
  const s = r.summary;
  const p = r.prevSummary;
  const loss = s.profit < 0;
  return (
    <>
      <section aria-label="Profit" className="grid grid-cols-[1fr_auto_1fr_auto_1fr_auto_1.2fr] gap-2.5 max-[900px]:grid-cols-1 max-[900px]:[&>span]:hidden">
        <Box label="Sold for" value={formatRs(s.soldFor)} sub={`${s.bills} bill${s.bills === 1 ? "" : "s"}`} />
        <Op c="−" />
        <Box label="Bought for" value={formatRs(s.boughtFor)} />
        <Op c="−" />
        <Box label="Expenses" value={formatRs(s.expenses)} />
        <Op c="=" />
        <Box
          label={loss ? "Loss" : "Profit"}
          value={formatRs(Math.abs(s.profit))}
          tone={loss ? "bad" : "ok"}
          sub={`${r.prevText[0].toUpperCase()}${r.prevText.slice(1)}: ${p.profit < 0 ? "loss " : ""}${formatRs(Math.abs(p.profit))}`}
        />
      </section>
      <section className="kpis !grid-cols-3 max-[700px]:!grid-cols-1" aria-label="Money">
        <div className="kpi">
          <span>Money received</span>
          <b>{formatRs(s.moneyReceived)}</b>
        </div>
        <div className="kpi">
          <span>New credit given</span>
          <b>{formatRs(s.newCredit)}</b>
        </div>
        <div className="kpi">
          <span>Total credit to collect</span>
          <b>{formatRs(r.creditToCollect)}</b>
          <small>as of today</small>
        </div>
      </section>
      {!print ? (
        <section className="card p-[18px]" aria-labelledby="h-days">
          <h2 id="h-days" className="m-0 mb-3 text-[15px] font-semibold">
            Sales each day
          </h2>
          <BarChart data={r.series} highlight={r.period.kind === "daily" ? r.period.to : undefined} label="Sales each day" hrefFor={link} />
          <p className="note m-0 mt-2">Click a bar to open that day.</p>
        </section>
      ) : null}
      <div className="grid grid-cols-2 gap-3.5 max-[900px]:grid-cols-1">
        <section className="card" aria-labelledby="h-top">
          <h2 id="h-top" className="card-head m-0">
            Items that earned the most
          </h2>
          <ItemTable rows={r.items.slice(0, 5)} />
          {seeAll && r.items.length > 5 ? (
            <p className="m-0 px-[18px] py-3 text-[13px]">
              <Link to={seeAll} className="underline underline-offset-4">
                See all {r.items.length}
              </Link>
            </p>
          ) : null}
        </section>
        <section className="card" aria-labelledby="h-todo">
          <h2 id="h-todo" className="card-head m-0">
            What to do
          </h2>
          {r.advice.length === 0 ? (
            <p className="m-0 flex items-center gap-2 p-[18px] text-ok">
              <CircleCheck size={18} strokeWidth={1.5} aria-hidden /> All clear. Nothing to fix.
            </p>
          ) : (
            <ul className="m-0 list-none divide-y divide-line p-0">
              {r.advice.map((a) => {
                const body = (
                  <>
                    <AlertTriangle size={18} strokeWidth={1.5} aria-hidden className={`mt-0.5 shrink-0 ${a.tone === "bad" ? "text-bad" : "text-warn"}`} />
                    <span>
                      <b className="block text-[14px] font-semibold">{a.title}</b>
                      <small className="text-[13px] text-muted">{a.detail}</small>
                    </span>
                  </>
                );
                return (
                  <li key={a.title}>
                    {a.href && !print ? (
                      <Link to={a.href} className="flex min-h-11 items-start gap-3 px-[18px] py-3 hover:bg-soft">
                        {body}
                      </Link>
                    ) : (
                      <div className="flex items-start gap-3 px-[18px] py-3">{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}

function ItemTable({ rows, total }: { rows: Report["items"]; total?: boolean }) {
  const sum = (f: (i: Report["items"][number]) => number) => rows.reduce((s, i) => s + f(i), 0);
  return (
    <div className="table-scroll">
      <table className="tbl">
        <thead>
          <tr>
            <th>Item</th>
            <th className="r">Qty</th>
            <th className="r">Bought at</th>
            <th className="r">Sold at</th>
            <th className="r">Profit</th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={5} className="py-8 text-center text-muted">
                Nothing sold
              </td>
            </tr>
          ) : null}
          {rows.map((i) => (
            <tr key={i.productId}>
              <td>
                {i.product} <span className="text-muted">{i.unit}</span>
                {i.belowCost ? <span className="ml-1.5 text-[12px] text-bad">Below cost</span> : null}
              </td>
              <td className="r">{i.qty}</td>
              <td className="r">{formatRs(i.boughtFor)}</td>
              <td className="r">{formatRs(i.soldFor)}</td>
              <td className={`r ${i.profit < 0 ? "text-bad" : ""}`}>{formatRs(i.profit)}</td>
            </tr>
          ))}
        </tbody>
        {total && rows.length ? (
          <tfoot>
            <tr className="font-semibold">
              <td>Total</td>
              <td className="r">{sum((i) => i.qty)}</td>
              <td className="r">{formatRs(sum((i) => i.boughtFor))}</td>
              <td className="r">{formatRs(sum((i) => i.soldFor))}</td>
              <td className="r">{formatRs(sum((i) => i.profit))}</td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}

function Items({ r }: { r: Report }) {
  return (
    <section className="card" aria-label="Items">
      <ItemTable rows={r.items} total />
    </section>
  );
}

const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
const METHOD_COLOR: Record<string, string> = Object.fromEntries(METHOD_SERIES.map((m) => [m.label, m.color]));

/**
 * Top five parts get a colour, the rest fold into a grey "Other". Colours follow the name,
 * not the rank: the five are coloured in A–Z order, and payment methods keep the colours
 * they have in the daily chart.
 */
function colourParts(rows: Breakdown, byMethod: boolean) {
  const pos = rows.filter((x) => x.value > 0);
  const top = pos.slice(0, 5);
  const rest = pos.slice(5).reduce((s, x) => s + x.value, 0);
  const order = [...top.map((x) => x.label)].sort((a, b) => a.localeCompare(b));
  const parts = top.map((x) => ({ ...x, color: byMethod ? (METHOD_COLOR[x.label] ?? "var(--chart-grey)") : SERIES[order.indexOf(x.label)] }));
  if (rest > 0) parts.push({ label: `Other (${pos.length - 5})`, value: rest, color: "var(--chart-grey)" });
  return parts;
}

function Bars({ title, rows, byMethod = false }: { title: string; rows: Breakdown; byMethod?: boolean }) {
  const parts = colourParts(rows, byMethod);
  const total = parts.reduce((s, x) => s + x.value, 0);
  return (
    <section className="card grid content-start gap-3 p-[18px]" aria-label={title}>
      <h3 className="m-0 text-[14px] font-semibold">{title}</h3>
      {parts.length === 0 ? <p className="note m-0">Nothing sold</p> : null}
      {parts.length ? (
        <span className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-soft" aria-hidden>
          {parts.map((x) => (
            <span key={x.label} className="block h-full min-w-[3px]" style={{ width: `${(x.value / total) * 100}%`, background: x.color }} title={`${x.label}: ${formatRs(x.value)}`} />
          ))}
        </span>
      ) : null}
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {parts.map((x) => (
          <li key={x.label} className="flex items-center gap-2 text-[13px]">
            <span className="size-2.5 flex-none rounded-[3px]" style={{ background: x.color }} aria-hidden />
            <span className="min-w-0 flex-1 truncate">{x.label}</span>
            <span className="whitespace-nowrap font-semibold">{formatRs(x.value)}</span>
            <span className="w-10 text-right text-muted">{Math.round((x.value / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Customers({ r, print }: { r: Report; print?: boolean }) {
  return (
    <>
      <section className="card" aria-label="Customers">
        <div className="table-scroll">
          <table className="tbl">
            <thead>
              <tr>
                <th>Customer</th>
                <th className="r">Sold for</th>
                <th className="r">Profit</th>
                <th className="r">Owes now</th>
              </tr>
            </thead>
            <tbody>
              {r.customers.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    Nothing sold
                  </td>
                </tr>
              ) : null}
              {r.customers.map((c) => (
                <tr key={c.customerId}>
                  <td>{c.customerType === "walkin" || print ? c.customer : <Link to={`/customers?c=${c.customerId}`} className="underline-offset-4 hover:underline">{c.customer}</Link>}</td>
                  <td className="r">{formatRs(c.soldFor)}</td>
                  <td className="r">{formatRs(c.profit)}</td>
                  <td className="r">{c.customerType === "walkin" ? "" : formatRs(c.owesNow)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {!print ? (
        <div className="grid grid-cols-2 gap-3.5 max-[700px]:grid-cols-1">
          <Bars title="Who buys" rows={r.breakdowns.who} />
          <Bars title="Where they are" rows={r.breakdowns.where} />
          <Bars title="What they buy" rows={r.breakdowns.what} />
          <Bars title="How they pay" rows={r.breakdowns.how} byMethod />
        </div>
      ) : null}
    </>
  );
}

function Bills({ r }: { r: Report }) {
  const rows = r.bills.slice(0, 60);
  const credit = (c: Paisa) => (c > 0 ? formatRs(c) : "");
  return (
    <section className="card" aria-label="Bills">
      <div className="table-scroll">
        <table className="tbl">
          <thead>
            <tr>
              <th>Bill</th>
              <th>Customer</th>
              <th>Date</th>
              <th className="r">Amount</th>
              <th className="r">Profit</th>
              <th className="r">Credit</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted">
                  No bills in this period
                </td>
              </tr>
            ) : null}
            {rows.map((b) => (
              <tr key={b.saleId}>
                <td className="whitespace-nowrap font-mono text-[13px]">
                  <Link to={`/bills/${b.saleId}`} className="underline-offset-4 hover:underline">
                    {b.invoiceNo}
                  </Link>
                </td>
                <td>{b.customer}</td>
                <td className="whitespace-nowrap">{formatDate(b.date)}</td>
                <td className="r">{formatRs(b.amount)}</td>
                <td className={`r ${b.profit < 0 ? "text-bad" : ""}`}>{formatRs(b.profit)}</td>
                <td className="r text-warn">{credit(b.credit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {r.bills.length > 60 ? <p className="note m-0 px-[18px] py-3">Showing the latest 60 of {r.bills.length} bills. The Excel file has them all.</p> : null}
    </section>
  );
}

/** Every money-in and money-out entry, and the cash position at the end of the period. */
function Money({ r }: { r: Report }) {
  const rows = [...r.money].reverse();
  const shown = rows.slice(0, 60);
  const inSum = r.money.reduce((s, m) => s + m.amountIn, 0);
  const outSum = r.money.reduce((s, m) => s + m.amountOut, 0);
  return (
    <section className="card" aria-labelledby="h-money">
      <h2 id="h-money" className="card-head m-0">
        Money in and out
      </h2>
      <div className="table-scroll">
        <table className="tbl">
          <thead>
            <tr>
              <th>Date</th>
              <th>Entry</th>
              <th>Who</th>
              <th>Method</th>
              <th className="r">Money in</th>
              <th className="r">Money out</th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-8 text-center text-muted">
                  No money in or out in this period
                </td>
              </tr>
            ) : null}
            {shown.map((m, i) => (
              <tr key={i}>
                <td className="whitespace-nowrap">{formatDate(m.date)}</td>
                <td>{m.kind}</td>
                <td>
                  {m.who}
                  {m.note ? <small className="block text-muted">{m.note}</small> : null}
                </td>
                <td>{m.method}</td>
                <td className="r text-ok">{m.amountIn ? formatRs(m.amountIn) : ""}</td>
                <td className="r">{m.amountOut ? formatRs(m.amountOut) : ""}</td>
              </tr>
            ))}
          </tbody>
          {r.money.length ? (
            <tfoot>
              <tr className="font-semibold">
                <td colSpan={4}>Total</td>
                <td className="r">{formatRs(inSum)}</td>
                <td className="r">{formatRs(outSum)}</td>
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      <p className="m-0 border-t border-line px-[18px] py-3 text-[14px]">
        Cash and bank on {formatDate(r.period.to)}: <b>{formatRs(r.cashNow)}</b>
        <span className="text-muted"> (cash in hand before SURGICOZ {formatRs(r.openingCash)}, plus all money in, minus all money out)</span>
      </p>
      {r.money.length > 60 ? <p className="note m-0 px-[18px] pb-3">Showing the latest 60 of {r.money.length} entries. The Excel file has them all.</p> : null}
    </section>
  );
}
