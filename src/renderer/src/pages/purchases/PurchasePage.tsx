import { Link, useNavigate, useParams } from "react-router";
import { Check, Pencil, Trash2 } from "lucide-react";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { Gone, SubHead } from "../../components/Kit";
import { ClickRow, Table } from "../../components/StockUi";
import { deletePurchase } from "../../lib/purchases";
import { useApi } from "../../lib/query";

/** One purchase: what was bought, at what rate, and how much of it is left. */
export function PurchasePage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const q = useApi(["purchases", "order", id], () => window.api.purchases.order(id));
  const u = q.data;
  if (u === null) return <Gone what="This purchase was deleted" back="/purchases" />;
  if (!u) return <p className="note">{q.error?.message ?? "Loading…"}</p>;
  const here = u.status === "received";
  const none = <span className="text-muted">{NOT_RECORDED}</span>;
  return (
    <>
      <SubHead
        back="/purchases"
        backLabel="Purchases"
        title={u.billRef || u.number}
        sub={
          <>
            <Link to={`/wholesalers/${u.supplierId}`} className="underline underline-offset-4">
              {u.supplierName}
            </Link>
            , {formatDate(u.receivedDate ?? u.date)}. {here ? "Received." : "On the way."}
          </>
        }
      >
        {here ? null : (
          <Link to={`/purchases/edit/${id}?arrived=1`} className="btn btn-accent">
            <Check size={18} strokeWidth={1.75} aria-hidden /> Receive
          </Link>
        )}
        <Link to={`/purchases/edit/${id}`} className={`btn ${here ? "btn-accent" : "btn-outline"}`}>
          <Pencil size={18} strokeWidth={1.75} aria-hidden /> Edit purchase
        </Link>
        <button type="button" className="btn btn-outline btn-del" onClick={() => deletePurchase({ id, name: u.billRef || u.number, received: here }, () => nav("/purchases"))}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete
        </button>
      </SubHead>
      <section className="card">
        <Table head={["Product", "Batch", "Expiry", ">Quantity", ">Rate", ">Amount", ...(here ? [">Left"] : [])]} empty="No items">
          {u.lines.map((l) => {
            const qty = here ? l.qtyReceived : l.qtyOrdered;
            return (
              <ClickRow key={l.id} onOpen={() => nav(`/inventory/${l.productId}`)} label={l.productName}>
                <td>
                  <b>{l.productName}</b>
                  <span className="sub">{l.sku}</span>
                </td>
                <td>{l.batch && l.batch.batchNo !== NOT_RECORDED ? l.batch.batchNo : none}</td>
                <td className="whitespace-nowrap">{l.batch?.expiryDate ? formatDate(l.batch.expiryDate) : none}</td>
                <td className="r">{qty}</td>
                <td className="r">{formatRs(l.rate)}</td>
                <td className="r">
                  <b>{formatRs(qty * l.rate)}</b>
                </td>
                {here ? <td className="r">{l.batch?.left ?? 0}</td> : null}
              </ClickRow>
            );
          })}
        </Table>
        <div className="pager text-[20px] font-semibold">
          <span className="flex-1">Total</span>
          {formatRs(u.total)}
        </div>
      </section>
    </>
  );
}
