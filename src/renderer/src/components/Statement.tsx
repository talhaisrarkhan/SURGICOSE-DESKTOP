import { useNavigate } from "react-router";
import type { StatementRow } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs } from "@shared/money";
import { deleteBill, editBill } from "../lib/bills";
import { deletePayment } from "../lib/people";
import { deletePurchase } from "../lib/purchases";
import { Acts, DeleteAct, EditAct, shortDate, usePager } from "./Kit";
import { editPayment } from "./MoneyForms";
import { deleteReturn, deleteSentBack, editReturnById, sendBackForm } from "./StockForms";
import { ClickRow, Table } from "./StockUi";
import { toast } from "./Toaster";

/** Everything that changed what a customer or wholesaler owes, newest first. Each entry can be changed here. */
export function Statement({ rows, party, editParty }: { rows: StatementRow[]; party: { id: string; name: string }; /** Opens the form with the opening balance. */ editParty: () => void }) {
  const nav = useNavigate();
  const [shown, pager] = usePager([...rows].reverse());

  const edit = (r: StatementRow) => {
    if (r.kind === "opening" || !r.id) return editParty();
    if (r.kind === "sale") return void editBill(r.id, nav);
    if (r.kind === "return") return editReturnById(r.saleId!, r.id);
    if (r.kind === "payment") return editPayment(r.id);
    if (r.kind === "purchase") return void nav(`/purchases/edit/${r.id}`);
    window.api.purchases.view().then(
      (v) => sendBackForm(party, v.returns.find((x) => x.id === r.id)),
      (e: Error) => toast(e.message, true),
    );
  };
  const open = (r: StatementRow) => (r.kind === "sale" ? void nav(`/bills/${r.id}`) : r.kind === "purchase" ? void nav(`/purchases/${r.id}`) : edit(r));
  const remove = (r: StatementRow) => {
    const id = r.id!;
    if (r.kind === "sale")
      return void window.api.sales.bill(id).then(
        (b) => b && deleteBill({ ...b, customer: b.customer.name, method: b.paymentMethod }),
        (e: Error) => toast(e.message, true),
      );
    if (r.kind === "return") return deleteReturn(id);
    if (r.kind === "payment") return deletePayment({ id, amount: r.bill || r.paid, date: r.date ?? today() });
    if (r.kind === "purchase") return deletePurchase({ id, name: r.entry.replace(/^Purchase /, ""), received: true });
    return deleteSentBack(id);
  };

  return (
    <>
      <Table head={["What happened", "Date", ">Amount", ">Balance after", ""]} empty="Nothing yet">
        {shown.map((r) => {
          const n = r.bill - r.paid;
          return (
            <ClickRow key={r.kind + r.id} onOpen={() => open(r)} label={r.entry}>
              <td>
                <b className="font-semibold">{r.entry}</b>
              </td>
              <td className="whitespace-nowrap">{shortDate(r.date)}</td>
              <td className="r">
                {n ? (
                  <b className={n < 0 ? "text-ok" : ""}>
                    {n < 0 ? "−" : "+"}
                    {formatRs(Math.abs(n))}
                  </b>
                ) : (
                  <span className="text-muted">{formatRs(r.bill)}</span>
                )}
              </td>
              <td className="r">{formatRs(r.balance)}</td>
              <td className="r">
                {r.kind === "opening" ? null : (
                  <Acts>
                    <EditAct what="entry" onClick={() => edit(r)} />
                    <DeleteAct what="entry" onClick={() => remove(r)} />
                  </Acts>
                )}
              </td>
            </ClickRow>
          );
        })}
      </Table>
      {pager}
    </>
  );
}

/** What they owe (or you owe), large, with their contact details. */
export function PartyCard({ label, amount, details }: { label: string; amount: number; details: [string, string][] }) {
  const rows = details.filter((d) => d[1]);
  return (
    <section className="card p-5">
      <p className="m-0 text-muted">{label}</p>
      <div className="num text-[34px] font-semibold leading-[1.1] tracking-[-.03em]" data-testid="party-balance">
        {formatRs(Math.abs(amount))}
      </div>
      {rows.length ? (
        <dl className="kv mt-3">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}
