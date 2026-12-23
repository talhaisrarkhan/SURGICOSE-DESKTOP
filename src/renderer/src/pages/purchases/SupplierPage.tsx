import { Link, useNavigate, useParams } from "react-router";
import { Banknote, Pencil, Plus, Trash2, Undo2, Wallet } from "lucide-react";
import { Gone, SubHead } from "../../components/Kit";
import { paySupplier, supplierForm } from "../../components/MoneyForms";
import { PartyCard, Statement } from "../../components/Statement";
import { sendBackForm } from "../../components/StockForms";
import { AgeingBar } from "../../components/StockUi";
import { deleteSupplier } from "../../lib/people";
import { useApi } from "../../lib/query";

/** One wholesaler: what you owe, every purchase, payment and return, and what to do next. */
export function SupplierPage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const view = useApi(["purchases", "view"], () => window.api.purchases.view());
  const statement = useApi(["purchases", "statement", id], () => window.api.purchases.statement(id));
  if (!view.data) return <p className="note">{view.error?.message ?? "Loading…"}</p>;
  const s = view.data.suppliers.find((x) => x.id === id);
  if (!s || s.deleted) return <Gone what="This wholesaler was deleted" back="/purchases?tab=wholesalers" />;
  return (
    <>
      <SubHead back="/purchases?tab=wholesalers" backLabel="Wholesalers" title={s.name} sub="Wholesaler">
        <button type="button" className="btn btn-outline" onClick={() => supplierForm(s)}>
          <Pencil size={18} strokeWidth={1.75} aria-hidden /> Edit wholesaler
        </button>
        <button type="button" className="btn btn-outline btn-del" onClick={() => deleteSupplier(s, () => nav("/purchases?tab=wholesalers"))}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete
        </button>
      </SubHead>
      <div className="det">
        <section className="card" aria-labelledby="h-st">
          <h2 id="h-st" className="card-head m-0">
            Statement
          </h2>
          {statement.data ? <Statement rows={statement.data} party={s} editParty={() => supplierForm(s)} /> : <p className="note p-5">{statement.error?.message ?? "Loading…"}</p>}
        </section>
        <aside className="side">
          <PartyCard
            label={s.owed < 0 ? "They owe you" : "You owe"}
            amount={s.owed}
            details={[
              ["Phone", s.phone],
              ["Place", s.address],
            ]}
          />
          <AgeingBar a={s.ageing} />
          <button type="button" className="btn btn-accent" onClick={() => paySupplier(id)}>
            <Banknote size={18} strokeWidth={1.75} aria-hidden /> Pay
          </button>
          <Link to={`/purchases/edit?supplier=${id}`} className="btn btn-outline">
            <Plus size={18} strokeWidth={1.75} aria-hidden /> New purchase
          </Link>
          <button type="button" className="btn btn-outline" onClick={() => sendBackForm(s)}>
            <Undo2 size={18} strokeWidth={1.75} aria-hidden /> Send stock back
          </button>
          {s.owed < 0 ? (
            <button type="button" className="btn btn-outline" onClick={() => paySupplier(id, "refund")}>
              <Wallet size={18} strokeWidth={1.75} aria-hidden /> Money back from them
            </button>
          ) : null}
        </aside>
      </div>
    </>
  );
}
