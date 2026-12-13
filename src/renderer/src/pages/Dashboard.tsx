import { Banknote, Boxes, Package, Warehouse } from "lucide-react";
import { formatRs, formatRsShort } from "@shared/money";
import { PageHead } from "../components/Layout";
import { useApi } from "../lib/query";

/**
 * Milestone 1: shows what is in the data file, so the first-run seed can be checked
 * ("check the 106 products loaded"). Milestone 8 replaces this with the full dashboard.
 */
export function Dashboard() {
  const q = useApi(["dashboard", "summary"], () => window.api.dashboard.summary());
  const d = q.data;
  const tile = (label: string, value: string, sub: string, tone: string, Icon: typeof Package) => (
    <div className="kpi" style={{ ["--tone" as string]: `var(${tone})` }}>
      <span>
        <i className="kpi-icon" aria-hidden>
          <Icon size={16} strokeWidth={1.5} />
        </i>
        {label}
      </span>
      <b>{value}</b>
      <small>{sub}</small>
    </div>
  );
  return (
    <>
      <PageHead title="Dashboard" />
      {d ? (
        <section className="kpis" aria-label="Your data">
          {tile("Products", String(d.products), `${d.productsWithPhoto} with an example photo`, "--s1", Package)}
          {tile("Stock value", formatRsShort(d.stockValue), `${d.unitsInStock.toLocaleString("en-US")} units in ${d.batches} batches, at cost`, "--s2", Boxes)}
          {tile("Wholesalers", String(d.wholesalers), "from your 8 Dec bills", "--s3", Warehouse)}
          {tile("You owe wholesalers", formatRsShort(d.owedToWholesalers), formatRs(d.owedToWholesalers), "--s4", Banknote)}
        </section>
      ) : (
        <p className="note">{q.error ? q.error.message : "Loading…"}</p>
      )}
      <section className="card">
        <div className="card-head">Coming next</div>
        <div className="card-body">
          <p className="note">Sales, profit, the sales chart and Today&apos;s work arrive with billing and reports in later milestones.</p>
        </div>
      </section>
    </>
  );
}
