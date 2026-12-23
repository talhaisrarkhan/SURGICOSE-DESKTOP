import { RotateCcw, Trash2 } from "lucide-react";
import type { BinItem, BinKind } from "@shared/api";
import { karachiDay } from "@shared/dates";
import { formatRs } from "@shared/money";
import { act, ask } from "../components/Dialogs";
import { Acts, DeleteAct, shortDate, usePager } from "../components/Kit";
import { PageHead } from "../components/Layout";
import { Table } from "../components/StockUi";
import { useApi } from "../lib/query";

const KIND: Record<BinKind, string> = {
  sale: "Bill",
  return: "Customer return",
  product: "Product",
  customer: "Customer",
  supplier: "Wholesaler",
  purchase: "Purchase",
  sent_back: "Sent back",
  payment: "Payment",
  expense: "Expense",
  stock: "Stock change",
  category: "Category",
};

/** Everything that was deleted, ready to be put back. */
export function Deleted() {
  const q = useApi(["bin"], () => window.api.bin.list());
  const [rows, pager] = usePager<BinItem>(q.data ?? []);
  return (
    <>
      <PageHead title="Deleted items" sub="Nothing is lost by mistake. Put anything back from here.">
        {q.data?.length ? (
          <button
            type="button"
            className="btn btn-outline btn-del"
            onClick={() => ask({ title: "Delete all for good?", text: "You can’t get these back.", yes: "Delete all", run: () => window.api.bin.empty() })}
          >
            <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete all for good
          </button>
        ) : null}
      </PageHead>
      <section className="card">
        {!q.data ? (
          <p className="note p-5">{q.error?.message ?? "Loading…"}</p>
        ) : (
          <Table head={["Item", "Type", ">Amount", ""]} empty="Nothing deleted">
            {rows.map((r) => (
              <tr key={r.kind + r.id}>
                <td>
                  <b>{r.name}</b>
                  <span className="sub">Deleted {shortDate(karachiDay(new Date(r.deletedAt)))}</span>
                </td>
                <td>{KIND[r.kind]}</td>
                <td className="r">{r.amount === null ? "" : formatRs(r.amount)}</td>
                <td className="r">
                  <Acts>
                    <button type="button" className="btn btn-outline" onClick={() => void act(() => window.api.bin.restore({ kind: r.kind, id: r.id }))}>
                      <RotateCcw size={18} strokeWidth={1.75} aria-hidden /> Put back
                    </button>
                    <DeleteAct
                      what={`${r.name} for good`}
                      onClick={() => ask({ title: "Delete for good?", text: "You can’t get it back after this.", yes: "Delete for good", run: () => window.api.bin.hide({ kind: r.kind, id: r.id }) })}
                    />
                  </Acts>
                </td>
              </tr>
            ))}
          </Table>
        )}
        {pager}
      </section>
    </>
  );
}
