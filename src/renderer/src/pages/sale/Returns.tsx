import { useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Search, Undo2 } from "lucide-react";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { PageHead } from "../../components/Layout";
import { Chip, ClickRow, Table } from "../../components/StockUi";
import { useApi } from "../../lib/query";

const METHOD: Record<string, string> = { cash: "Cash", jazzcash: "JazzCash", bank: "Bank", credit: "Credit" };

/**
 * Customer returns (from New sale): find the bill the items were sold on, by bill number,
 * customer or item, and return from it. The return itself happens on the bill (§6.4).
 */
export function Returns() {
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") ?? "";
  const data = useApi(["sales", "returns", q], () => window.api.sales.returns(q));
  const d = data.data;

  return (
    <>
      <PageHead title="Customer returns" sub="Find the bill the items were sold on, then choose what came back and whether it can be sold again.">
        <button type="button" className="btn btn-outline" onClick={() => nav("/sale")}>
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> New sale
        </button>
      </PageHead>

      <label className="relative block max-w-[520px]">
        <span className="sr-only">Find a bill</span>
        <Search size={18} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        <input
          id="returns-search"
          autoFocus
          className="input !pl-10"
          placeholder="Bill no., customer or item"
          value={q}
          onChange={(e) => setSp(e.target.value ? { q: e.target.value } : {}, { replace: true })}
          autoComplete="off"
          spellCheck={false}
        />
      </label>

      {!d ? (
        <p className="note">{data.error ? data.error.message : "Loading…"}</p>
      ) : (
        <>
          <section className="card" aria-label="Bills">
            <Table head={["Bill", "Customer", "Date", ">Amount", ">Items", ""]} empty={q ? "No bill matches. Try the bill number printed on the customer's bill." : "No bills yet."}>
              {d.bills.map((b) => {
                const left = b.sold - b.returned;
                return (
                  <ClickRow key={b.id} onOpen={() => nav(`/bills/${b.id}`)} label={`Bill ${b.invoiceNo}`}>
                    <td className="font-mono text-[13px]">{b.invoiceNo}</td>
                    <td>
                      {b.customer} {b.walkIn ? null : <Chip>{METHOD[b.method]}</Chip>}
                    </td>
                    <td className="whitespace-nowrap">{formatDate(b.date)}</td>
                    <td className="r">{formatRs(b.total)}</td>
                    <td className="r whitespace-nowrap">
                      {b.sold}
                      {b.returned ? <small className="block text-muted">{b.returned} returned</small> : null}
                    </td>
                    <td className="r">
                      {left > 0 ? (
                        <button type="button" className="btn btn-accent" onClick={() => nav(`/bills/${b.id}?return=1`)}>
                          <Undo2 size={16} strokeWidth={1.5} aria-hidden /> Return
                        </button>
                      ) : (
                        <Chip>All returned</Chip>
                      )}
                    </td>
                  </ClickRow>
                );
              })}
            </Table>
            {d.bills.length === 40 ? <p className="note m-0 px-5 pb-4">Showing the latest 40. Type to find an older bill.</p> : null}
          </section>

          <section className="card" aria-labelledby="ret-h">
            <h2 id="ret-h" className="card-head m-0">
              Recent returns
            </h2>
            <Table head={["Date", "Bill", "Customer", ">Units", ">Value", ">Money"]} empty="No returns yet.">
              {d.returns.map((r) => (
                <ClickRow key={r.id} onOpen={() => nav(`/bills/${r.saleId}`)} label={`Return on bill ${r.invoiceNo}`}>
                  <td className="whitespace-nowrap">{formatDate(r.date)}</td>
                  <td className="font-mono text-[13px]">{r.invoiceNo}</td>
                  <td>{r.customer}</td>
                  <td className="r whitespace-nowrap">
                    {r.units}
                    {r.damaged ? <small className="block text-bad">{r.damaged} damaged</small> : null}
                  </td>
                  <td className="r">{formatRs(r.total)}</td>
                  <td className="r">{r.cashRefund ? `${formatRs(r.cashRefund)} given back` : <span className="text-muted">Taken off balance</span>}</td>
                </ClickRow>
              ))}
            </Table>
          </section>
        </>
      )}
    </>
  );
}
