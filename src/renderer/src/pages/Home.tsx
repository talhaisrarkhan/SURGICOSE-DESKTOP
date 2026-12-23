import { Link } from "react-router";
import { Ban, ClipboardList, Clock, HardDrive, Package, Plus, Truck, Wallet, type LucideIcon } from "lucide-react";
import type { WorkIcon, WorkItem } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs } from "@shared/money";
import { Bars } from "../components/Bars";
import { BillTable } from "../components/BillTable";
import { Empty, shortDate } from "../components/Kit";
import { PageHead, startNewSale } from "../components/Layout";
import { expenseForm } from "../components/MoneyForms";
import { useApi } from "../lib/query";

const ICON: Record<WorkIcon, LucideIcon> = { backup: HardDrive, orders: ClipboardList, expired: Ban, expiring: Clock, low: Package, purchase: Truck, owes: Wallet };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Home: today's sales, the four figures that matter, what needs doing, and the latest bills. */
export function Home() {
  const q = useApi(["dashboard", "view"], () => window.api.dashboard.view());
  const d = q.data;
  const day = d?.today ?? today();
  return (
    <>
      <PageHead title={`${DAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]}, ${shortDate(day)}`} sub={d?.business}>
        <Link to="/purchases/edit" className="btn btn-outline">
          <Truck size={18} strokeWidth={1.75} aria-hidden /> Add stock
        </Link>
        <button type="button" className="btn btn-outline" onClick={() => expenseForm()}>
          <Wallet size={18} strokeWidth={1.75} aria-hidden /> Add expense
        </button>
        <Link to="/sale" className="btn btn-accent" onClick={startNewSale}>
          <Plus size={18} strokeWidth={1.75} aria-hidden /> New sale
        </Link>
      </PageHead>
      {!d ? (
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      ) : (
        <>
          <section className="hero" aria-label="Sales">
            <div>
              <p>Sold today</p>
              <div className="hero-big num">{formatRs(d.salesToday)}</div>
              <p>
                {d.billsToday} bill{d.billsToday === 1 ? "" : "s"}. Yesterday was {formatRs(d.salesYesterday)}.
              </p>
            </div>
            <Bars data={d.series} label="Sales in the last 14 days" />
          </section>
          <section className="kpis" aria-label="Money">
            <Kpi to="/reports?p=daily" name="Profit today" value={d.profitToday} bad={d.profitToday < 0} />
            <Kpi to="/money?tab=payments" name="Money in today" value={d.moneyInToday} />
            <Kpi to="/customers?show=owe" name="Customers owe you" value={d.creditToCollect} />
            <Kpi to="/purchases?tab=wholesalers" name="You owe wholesalers" value={d.owedToWholesalers} />
          </section>
          <div className="two">
            <section className="card" aria-labelledby="h-work">
              <h2 id="h-work" className="card-head m-0">
                Needs you
              </h2>
              {d.work.length ? d.work.map((w) => <Todo key={w.icon} w={w} />) : <Empty title="All clear">Nothing needs you right now.</Empty>}
            </section>
            <section className="card" aria-labelledby="h-bills">
              <div className="card-head">
                <h2 id="h-bills" className="m-0 text-[15px] font-semibold">
                  Latest bills
                </h2>
                <Link to="/bills" className="btn btn-ghost">
                  All bills
                </Link>
              </div>
              <BillTable rows={d.latest} short />
            </section>
          </div>
        </>
      )}
    </>
  );
}

function Kpi({ to, name, value, bad }: { to: string; name: string; value: number; bad?: boolean }) {
  return (
    <Link to={to} className="kpi">
      <span className="kpi-name">{name}</span>
      <b className={`num ${bad ? "text-bad" : ""}`}>{formatRs(value)}</b>
    </Link>
  );
}

function Todo({ w }: { w: WorkItem }) {
  const Icon = ICON[w.icon];
  return (
    <div className="todo">
      <span className={`dot dot-${w.tone}`}>
        <Icon size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <div>
        <b className="block font-semibold">{w.title}</b>
        <span className="sub">{w.detail}</span>
      </div>
      <Link to={w.to} className="btn btn-outline" aria-label={`${w.action}: ${w.title}`}>
        {w.action}
      </Link>
    </div>
  );
}
