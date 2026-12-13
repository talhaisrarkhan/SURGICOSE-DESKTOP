import { Link } from "react-router";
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
  const work = useApi(["dashboard", "work"], () => window.api.dashboard.work());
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
      <section className="card" aria-labelledby="h-work">
        <h2 id="h-work" className="card-head m-0">
          Today&apos;s work
        </h2>
        <ul className="m-0 list-none p-1.5">
          {work.data?.length ? (
            work.data.slice(0, 4).map((w) => (
              <li key={w.title}>
                <Link to={w.to} className="flex min-h-[52px] items-center gap-3 rounded-[10px] p-3 hover:bg-soft">
                  <i className={`size-2 flex-none rounded-full ${w.tone === "bad" ? "bg-bad" : "bg-warn"}`} aria-hidden />
                  <span>
                    <b className={`block text-sm font-semibold ${w.tone === "bad" ? "text-bad" : ""}`}>{w.title}</b>
                    <small className="text-[13px] text-muted">{w.detail}</small>
                  </span>
                </Link>
              </li>
            ))
          ) : (
            <li className="p-3.5 text-sm text-muted">{work.data ? "All clear. Nothing urgent today." : "\u00a0"}</li>
          )}
        </ul>
      </section>
    </>
  );
}
