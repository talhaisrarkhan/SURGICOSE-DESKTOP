import { Link, useParams } from "react-router";
import { ArrowLeft, Printer } from "lucide-react";
import type { LedgerKind } from "@shared/api";
import { formatDate } from "@shared/dates";
import { LEDGER_LABEL } from "@shared/stock";
import { PageHead } from "../../components/Layout";
import { useApi } from "../../lib/query";

const TONE: Partial<Record<LedgerKind, string>> = { write_off: "text-bad", supplier_return: "text-warn" };

/** Every stock move of one product, newest first, with a running balance (brief §6.5). */
export function Ledger() {
  const { id = "" } = useParams();
  const q = useApi(["inventory", "ledger", id], () => window.api.inventory.ledger(id));
  const back = (
    <Link to={`/inventory?p=${id}`} className="btn btn-outline">
      <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> Back
    </Link>
  );
  if (!q.data) {
    return (
      <>
        <PageHead title="Stock ledger">{back}</PageHead>
        <p className="note">{q.error ? q.error.message : q.data === null ? "This product was not found." : "Loading…"}</p>
      </>
    );
  }
  const { product: p, rows } = q.data;
  const totIn = rows.reduce((s, r) => s + r.qtyIn, 0);
  const totOut = rows.reduce((s, r) => s + r.qtyOut, 0);
  const newest = [...rows].reverse();
  const link = "underline decoration-line-strong underline-offset-4 hover:decoration-ink";
  return (
    <>
      <header className="page-head">
        <div>
          <h1 className="page-title">Stock ledger</h1>
          <p className="m-0 text-muted">
            {p.name} <span className="font-mono text-[13px]">{p.sku}</span>, counted in {p.unit}
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2.5">
          {back}
          <button type="button" className="btn btn-primary" onClick={() => window.print()}>
            <Printer size={16} strokeWidth={1.5} aria-hidden /> Print ledger
          </button>
        </div>
      </header>

      <section className="kpis !grid-cols-3" aria-label="Totals">
        <div className="kpi">
          <span>Came in</span>
          <b>{totIn}</b>
          <small>received, opening stock and customer returns</small>
        </div>
        <div className="kpi">
          <span>Went out</span>
          <b>{totOut}</b>
          <small>sold, sent back and written off</small>
        </div>
        <div className="kpi">
          <span>On hand now</span>
          <b>{totIn - totOut}</b>
          <small>all batches, including blocked ones</small>
        </div>
      </section>

      <section className="card" aria-label="Moves">
        <div className="table-scroll">
          <table className="tbl">
            <thead>
              <tr>
                <th>Date</th>
                <th>What</th>
                <th>Reference</th>
                <th>Batch</th>
                <th className="r">In</th>
                <th className="r">Out</th>
                <th className="r">Balance</th>
              </tr>
            </thead>
            <tbody>
              {newest.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted">
                    No stock has moved for this item yet
                  </td>
                </tr>
              ) : null}
              {newest.map((r) => (
                <tr key={r.id}>
                  <td className="whitespace-nowrap">{formatDate(r.day)}</td>
                  <td className={TONE[r.kind] ?? ""}>{LEDGER_LABEL[r.kind]}</td>
                  <td>
                    {r.to ? (
                      <Link to={r.to} className={`font-mono text-[13px] ${link}`}>
                        {r.ref}
                      </Link>
                    ) : (
                      <span className="text-[13px]">{r.ref}</span>
                    )}
                    {r.party ? <small className="block text-muted">{r.party}</small> : null}
                  </td>
                  <td className="font-mono text-[13px] whitespace-nowrap">
                    <Link to={`/trace?b=${r.batchId}`} className={link}>
                      {r.batchNo}
                    </Link>
                  </td>
                  <td className="r">{r.qtyIn || ""}</td>
                  <td className="r">{r.qtyOut || ""}</td>
                  <td className="r font-semibold">{r.balance}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
