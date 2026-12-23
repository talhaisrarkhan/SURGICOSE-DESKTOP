import { useState } from "react";
import { Link } from "react-router";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { formatRs } from "@shared/money";
import { BillTable } from "../../components/BillTable";
import { Acts, Chips, DeleteAct, EditAct, METHOD, Pager, SearchBox, shortDate, Tabs, usePager, useUrl } from "../../components/Kit";
import { PageHead, startNewSale } from "../../components/Layout";
import { deleteReturn, returnForm } from "../../components/StockForms";
import { ClickRow, Table } from "../../components/StockUi";

const FILTERS = [
  ["all", "All"],
  ["today", "Today"],
  ["week", "Last 7 days"],
  ["credit", "Credit"],
  ["cash", "Cash"],
  ["jazzcash", "JazzCash"],
  ["bank", "Bank"],
] as const;
type Filter = (typeof FILTERS)[number][0];

/** Every saved bill and every customer return. */
export function Bills() {
  const { sp, patch } = useUrl();
  const tab = sp.get("tab") === "returns" ? "returns" : "bills";
  const q = sp.get("q") ?? "";
  return (
    <>
      <PageHead title="Bills" sub="Open a bill to print it, or change it here">
        <Link to="/sale" className="btn btn-accent" onClick={startNewSale}>
          <Plus size={18} strokeWidth={1.75} aria-hidden /> New sale
        </Link>
      </PageHead>
      <Tabs
        label="Bills"
        value={tab}
        onChange={(t) => patch({ tab: t === "bills" ? null : t })}
        items={[
          ["bills", "Bills"],
          ["returns", "Returns"],
        ]}
      />
      <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder="Search bill number, customer or item" />
      {tab === "bills" ? <Saved key={`${q}|${sp.get("show")}`} q={q} filter={(FILTERS.find((f) => f[0] === sp.get("show"))?.[0] ?? "all") as Filter} onFilter={(f) => patch({ show: f === "all" ? null : f })} /> : <Returned q={q} />}
    </>
  );
}

function Saved({ q, filter, onFilter }: { q: string; filter: Filter; onFilter: (f: Filter) => void }) {
  const [page, setPage] = useState(0);
  const list = useQuery({ queryKey: ["sales", "list", q, filter, page], queryFn: () => window.api.sales.list({ q, filter, page }), placeholderData: keepPreviousData });
  const d = list.data;
  return (
    <>
      <Chips label="Which bills" items={FILTERS.map(([k, l]) => [k, l] as [Filter, string])} value={filter} onChange={onFilter} />
      <section className="card">
        {d ? <BillTable rows={d.rows} /> : <p className="note p-5">{list.error?.message ?? "Loading…"}</p>}
        {d ? <Pager page={d.page} pages={d.pages} count={d.count} go={setPage} /> : null}
        {d?.count ? (
          <div className="pager font-semibold" data-testid="bills-total">
            <span className="flex-1">
              {d.count} bill{d.count === 1 ? "" : "s"}
            </span>
            {formatRs(d.total)}
          </div>
        ) : null}
      </section>
    </>
  );
}

function Returned({ q }: { q: string }) {
  const list = useQuery({ queryKey: ["sales", "returns", q], queryFn: () => window.api.sales.returns(q), placeholderData: keepPreviousData });
  const [rows, pager] = usePager(list.data ?? []);
  return (
    <section className="card">
      {!list.data ? (
        <p className="note p-5">{list.error?.message ?? "Loading…"}</p>
      ) : (
        <Table head={["Return", "Date", "Items", "Given back as", ">Amount", ""]} empty="No returns" emptyMore="Open a bill and choose Return items.">
          {rows.map((r) => (
            <ClickRow key={r.id} onOpen={() => returnForm(r.saleId, r)} label={`Return by ${r.customer}`}>
              <td>
                <b>{r.customer}</b>
                <span className="sub">
                  From bill{" "}
                  <Link to={`/bills/${r.saleId}`} className="underline underline-offset-4">
                    {r.invoiceNo}
                  </Link>
                  {r.note ? `, ${r.note}` : ""}
                </span>
              </td>
              <td className="whitespace-nowrap">{shortDate(r.date)}</td>
              <td>
                {r.lines.map((l) => (
                  <span key={l.saleLineId + l.damaged} className="block">
                    {l.qty} × {l.name}
                    {l.damaged ? <span className="text-bad"> (damaged)</span> : null}
                  </span>
                ))}
              </td>
              <td>{r.refundMethod && r.cashRefund ? METHOD[r.refundMethod] : "Off their balance"}</td>
              <td className="r">
                <b>{formatRs(r.total)}</b>
              </td>
              <td className="r">
                <Acts>
                  <EditAct what="return" onClick={() => returnForm(r.saleId, r)} />
                  <DeleteAct what="return" onClick={() => deleteReturn(r.id)} />
                </Acts>
              </td>
            </ClickRow>
          ))}
        </Table>
      )}
      {pager}
    </section>
  );
}
