import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { AlertTriangle, Download, MessageCircle, Printer } from "lucide-react";
import { addDays, formatDate, formatDmy, isIsoDay, parseDmy, today, type IsoDay } from "@shared/dates";
import { formatRs, type Paisa } from "@shared/money";
import { METHOD_SERIES, PERIODS, whatsappReport, type Breakdown, type PeriodKind, type Report } from "@shared/report";
import { Bars } from "../../components/Bars";
import { Chips, OwesYou, Tabs, usePager } from "../../components/Kit";
import { PageHead } from "../../components/Layout";
import { receivePayment } from "../../components/MoneyForms";
import { ClickRow, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

type Tab = "summary" | "items" | "customers" | "bills";
const TABS: [Tab, string][] = [
  ["summary", "Summary"],
  ["items", "Items"],
  ["customers", "Customers"],
  ["bills", "Bills"],
];

const KINDS = PERIODS.map(([k, l]) => [k, l] as [PeriodKind, string]);

/** Reports. ?p=daily|7|30|90|custom, ?d=<end day>, ?from=<first day> (custom), ?tab=… */
export function Reports() {
  const [sp, setSp] = useSearchParams();
  const now = today();
  const day = (k: string) => {
    const v = sp.get(k);
    return v && isIsoDay(v) && v <= now ? v : null;
  };
  const kind: PeriodKind = PERIODS.some(([k]) => k === sp.get("p")) ? (sp.get("p") as PeriodKind) : "30";
  const end = day("d") ?? now;
  const start = kind === "custom" ? (day("from") ?? addDays(end, -29)) : undefined;
  const tab: Tab = TABS.some(([k]) => k === sp.get("tab")) ? (sp.get("tab") as Tab) : "summary";
  const q = useApi(["reports", kind, end, start], () => window.api.reports.get({ kind, end, start }));
  const r = q.data;

  const go = (o: { p?: PeriodKind; d?: string | null; from?: string; tab?: Tab }) => {
    const u = new URLSearchParams();
    const p = o.p ?? kind;
    if (p !== "30") u.set("p", p);
    const d = o.d === undefined ? (p === "daily" || p === "custom" ? end : null) : o.d;
    if (d && d !== now) u.set("d", d);
    const from = o.from ?? start;
    if (p === "custom") u.set("from", from ?? addDays(d ?? now, -29));
    const t = o.tab ?? tab;
    if (t !== "summary") u.set("tab", t);
    setSp(u);
  };
  const title = kind === "daily" ? "Daily report" : kind === "custom" ? "Report" : `${kind}-day report`;
  const itemsLink = () => {
    const u = new URLSearchParams(sp);
    u.set("tab", "items");
    return `/reports?${u}`;
  };

  async function copy() {
    if (!r) return;
    await window.api.app.copy(whatsappReport({ business: r.business, period: `${title}: ${r.periodText}`, s: r.summary, items: r.items, creditGiven: r.creditGiven, creditBack: r.creditBack, creditToCollect: r.creditToCollect }));
    toast("Report copied. Paste it in WhatsApp.");
  }
  async function excel() {
    try {
      const x = await window.api.reports.excel({ kind, end, start });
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
          <button type="button" className="btn btn-outline" disabled={!r} onClick={() => void copy()}>
            <MessageCircle size={18} strokeWidth={1.75} aria-hidden /> Copy for WhatsApp
          </button>
          <button type="button" className="btn btn-outline" disabled={!r} onClick={() => void excel()}>
            <Download size={18} strokeWidth={1.75} aria-hidden /> Export
          </button>
          <button type="button" className="btn btn-outline" disabled={!r} onClick={() => void print()}>
            <Printer size={18} strokeWidth={1.75} aria-hidden /> Print
          </button>
        </PageHead>
      </div>

      <div className="flex flex-wrap items-end gap-3 no-print">
        <Chips label="Period" items={KINDS} value={kind} onChange={(k) => go({ p: k, d: k === "custom" ? end : null })} />
        {kind === "daily" ? <DayPicker key={end} day={end} today={now} go={(d) => go({ d })} /> : null}
        {kind === "custom" ? (
          <>
            <input type="date" className="input !w-[170px]" aria-label="From" max={end} value={start} onChange={(e) => e.target.value && go({ from: e.target.value })} />
            <input type="date" className="input !w-[170px]" aria-label="To" min={start} max={now} value={end} onChange={(e) => e.target.value && go({ d: e.target.value })} />
          </>
        ) : null}
      </div>
      <div className="no-print">
        <Tabs label="Report sections" items={TABS} value={tab} onChange={(k) => go({ tab: k })} />
      </div>

      {!r ? (
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      ) : (
        <>
          <div className="grid gap-[18px] print:hidden">
            {tab === "summary" ? <Summary r={r} seeAll={itemsLink()} /> : null}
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
              {title}: {r.periodText}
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

const Fig = ({ label, value, tone = "" }: { label: string; value: Paisa; tone?: string }) => (
  <div>
    <span>{label}</span>
    <b className={`num ${tone}`}>{formatRs(value)}</b>
  </div>
);

function Summary({ r, print, seeAll }: { r: Report; print?: boolean; seeAll?: string }) {
  const s = r.summary;
  const p = r.prevSummary;
  const loss = s.profit < 0;
  return (
    <>
      <section className="card" aria-label="Profit">
        <div className="eq">
          <Fig label="Sold for" value={s.soldFor} />
          <i>−</i>
          <Fig label="You paid" value={s.boughtFor} />
          {s.lost ? <i>−</i> : null}
          {s.lost ? <Fig label="Damaged or lost" value={s.lost} /> : null}
          <i>−</i>
          <Fig label="Expenses" value={s.expenses} />
          <i>=</i>
          <Fig label={loss ? "Loss" : "Profit"} value={Math.abs(s.profit)} tone={loss ? "text-bad" : "text-ok"} />
        </div>
        <p className="note border-t border-line px-[18px] py-3">
          {s.bills} bill{s.bills === 1 ? "" : "s"}. {r.prevText[0]!.toUpperCase()}
          {r.prevText.slice(1)}: sold {formatRs(p.soldFor)}, {p.profit < 0 ? "loss" : "profit"} {formatRs(Math.abs(p.profit))}.
        </p>
      </section>
      <Credit r={r} print={print} />
      {!print && r.period.days > 1 ? (
        <section className="card" aria-labelledby="h-days">
          <h2 id="h-days" className="card-head m-0">
            Sales each day
          </h2>
          <div className="px-5 pb-5 pt-6">
            <Bars data={r.series} plain label="Sales each day" />
          </div>
        </section>
      ) : null}
      <div className="grid grid-cols-3 items-start gap-[18px] max-[1100px]:grid-cols-2">
        <Ranked
          title="Best sellers"
          rows={[...r.items].sort((a, b) => b.soldFor - a.soldFor).slice(0, 8).map((i) => ({ key: i.productId, name: i.product, value: i.soldFor, note: `${i.qty} sold, ${formatRs(i.profit)} profit${i.belowCost ? ", sold below cost" : ""}` }))}
          more={
            seeAll && r.items.length > 8 ? (
              <Link to={seeAll} className="underline underline-offset-4">
                See all {r.items.length}
              </Link>
            ) : null
          }
        />
        <Ranked title="Who buys most" rows={r.customers.slice(0, 8).map((c) => ({ key: c.customerId, name: c.customer, value: c.soldFor, note: `${c.bills} bill${c.bills === 1 ? "" : "s"}` }))} />
        <Ranked title="Money in and out" rows={moneyRows(r)} />
      </div>
      {!print && r.advice.length ? (
        <section className="card" aria-labelledby="h-todo">
          <h2 id="h-todo" className="card-head m-0">
            Worth a look
          </h2>
          {r.advice.map((a) => (
            <div key={a.title} className="todo">
              <span className={`dot dot-${a.tone === "bad" ? "bad" : "warn"}`}>
                <AlertTriangle size={20} strokeWidth={1.75} aria-hidden />
              </span>
              <div>
                <b className="block font-semibold">{a.title}</b>
                <span className="sub">{a.detail}</span>
              </div>
              {a.href ? (
                <Link to={a.href} className="btn btn-outline" aria-label={`See: ${a.title}`}>
                  See
                </Link>
              ) : null}
            </div>
          ))}
        </section>
      ) : null}
    </>
  );
}

/** What came in by each method (money given back taken off), and all that was paid out. */
function moneyRows(r: Report) {
  const net = new Map<string, number>(METHOD_SERIES.filter((m) => m.key !== "credit").map((m) => [m.label, 0]));
  let out = 0;
  for (const m of r.money) {
    if (m.kind === "Refund" || m.amountIn) net.set(m.method, (net.get(m.method) ?? 0) + m.amountIn - (m.kind === "Refund" ? m.amountOut : 0));
    else out += m.amountOut;
  }
  return [...[...net].map(([name, value]) => ({ key: name, name, value, note: "" })), { key: "out", name: "Paid out", value: out, note: "Wholesalers and expenses" }];
}

function Ranked({ title, rows, more }: { title: string; rows: { key: string; name: string; value: Paisa; note: string }[]; more?: React.ReactNode }) {
  const max = Math.max(1, ...rows.map((x) => x.value));
  return (
    <section className="card" aria-label={title}>
      <h2 className="card-head m-0">{title}</h2>
      <div className="hb">
        {rows.map((x) => (
          <div key={x.key}>
            <div className="flex justify-between gap-3">
              <span className="font-semibold">{x.name}</span>
              <span className="num whitespace-nowrap font-bold">{formatRs(x.value)}</span>
            </div>
            <u aria-hidden>
              <i style={{ width: `${Math.max(0, (x.value / max) * 100)}%` }} />
            </u>
            {x.note ? <span className="sub">{x.note}</span> : null}
          </div>
        ))}
        {rows.length ? null : <p className="note">Nothing in this period.</p>}
        {more}
      </div>
    </section>
  );
}

/** Credit given and paid back in the period, and who owes what now. */
function Credit({ r, print }: { r: Report; print?: boolean }) {
  const nav = useNavigate();
  const rows = r.credit.filter((c) => c.balance > 0 || c.given || c.back);
  const [paged, pager] = usePager(rows);
  return (
    <section className="card" aria-labelledby={print ? undefined : "h-credit"}>
      <h2 id={print ? undefined : "h-credit"} className="card-head m-0">
        Credit
      </h2>
      <div className="grid grid-cols-3 border-y border-line">
        {(
          [
            ["Sold on credit", r.creditGiven, ""],
            ["Paid back", r.creditBack, "text-ok"],
            ["Owed to you now", r.creditToCollect, "text-bad"],
          ] as const
        ).map(([label, value, tone]) => (
          <div key={label} className="kpi">
            <span className="kpi-name">{label}</span>
            <b className={`num ${tone}`}>{formatRs(value)}</b>
          </div>
        ))}
      </div>
      <Table head={["Customer", ">Sold on credit", ">Paid back", ">Owes now", ...(print ? [] : [""])]} empty="Nobody owes you">
        {(print ? rows : paged).map((c) => (
          <ClickRow key={c.id} onOpen={() => nav(`/customers/${c.id}`)} label={c.name}>
            <td>
              <b>{c.name}</b>
              {c.pastDue > 0 ? <span className="sub !text-bad">{formatRs(c.pastDue)} past due</span> : null}
            </td>
            <td className="r">{formatRs(c.given)}</td>
            <td className="r">{formatRs(c.back)}</td>
            <td className="r">
              <OwesYou n={c.balance} />
            </td>
            {print ? null : (
              <td className="r">
                <button type="button" className="btn btn-outline" onClick={() => receivePayment(c.id)} aria-label={`Receive payment from ${c.name}`}>
                  Receive
                </button>
              </td>
            )}
          </ClickRow>
        ))}
      </Table>
      {print ? null : pager}
    </section>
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
            <th className="r">You paid</th>
            <th className="r">Sold for</th>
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

function Parts({ title, rows, byMethod = false }: { title: string; rows: Breakdown; byMethod?: boolean }) {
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
                  <td>{c.customerType === "walkin" || print ? c.customer : <Link to={`/customers/${c.customerId}`} className="underline-offset-4 hover:underline">{c.customer}</Link>}</td>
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
          <Parts title="Who buys" rows={r.breakdowns.who} />
          <Parts title="Where they are" rows={r.breakdowns.where} />
          <Parts title="What they buy" rows={r.breakdowns.what} />
          <Parts title="How they pay" rows={r.breakdowns.how} byMethod />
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
