import { Link } from "react-router";
import { Plus } from "lucide-react";
import type { ExpenseRow, MoneyEntry } from "@shared/api";
import { formatRs } from "@shared/money";
import { Acts, DeleteAct, EditAct, METHOD, SearchBox, shortDate, Tabs, usePager, useUrl } from "../components/Kit";
import { PageHead } from "../components/Layout";
import { editPayment, expenseForm } from "../components/MoneyForms";
import { ClickRow, Table } from "../components/StockUi";
import { deleteExpense, deletePayment } from "../lib/people";
import { useApi } from "../lib/query";

/** Shop expenses, and payments with customers and wholesalers. */
export function Money() {
  const { sp, patch } = useUrl();
  const tab = sp.get("tab") === "payments" ? "payments" : "expenses";
  const q = sp.get("q") ?? "";
  return (
    <>
      <PageHead title="Money" sub="Shop expenses, and payments with customers and wholesalers">
        <button type="button" className="btn btn-accent" onClick={() => expenseForm()}>
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Add expense
        </button>
      </PageHead>
      <Tabs
        label="Money"
        value={tab}
        onChange={(t) => patch({ tab: t === "expenses" ? null : t, q: null })}
        items={[
          ["expenses", "Expenses"],
          ["payments", "Payments"],
        ]}
      />
      <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder={tab === "expenses" ? "Search expenses" : "Search by name"} />
      {tab === "expenses" ? <Expenses key={q} q={q.trim().toLowerCase()} /> : <Payments key={q} q={q.trim().toLowerCase()} />}
    </>
  );
}

function Expenses({ q }: { q: string }) {
  const list = useApi(["expenses"], () => window.api.expenses.list());
  const [rows, pager] = usePager<ExpenseRow>((list.data ?? []).filter((e) => e.title.toLowerCase().includes(q)));
  return (
    <section className="card">
      {!list.data ? (
        <p className="note p-5">{list.error?.message ?? "Loading…"}</p>
      ) : (
        <Table
          head={["Expense", "Date", "Paid by", ">Amount", ""]}
          empty={q ? "No expense matches" : "No expenses yet"}
          emptyMore={
            <button type="button" className="btn btn-accent mt-2" onClick={() => expenseForm()}>
              <Plus size={18} strokeWidth={1.75} aria-hidden /> Add expense
            </button>
          }
        >
          {rows.map((e) => (
            <ClickRow key={e.id} onOpen={() => expenseForm(e)} label={`Expense ${e.title}`}>
              <td>
                <b>{e.title}</b>
              </td>
              <td className="whitespace-nowrap">{shortDate(e.date)}</td>
              <td>{METHOD[e.method]}</td>
              <td className="r">
                <b>{formatRs(e.amount)}</b>
              </td>
              <td className="r">
                <Acts>
                  <EditAct what={e.title} onClick={() => expenseForm(e)} />
                  <DeleteAct what={e.title} onClick={() => deleteExpense(e)} />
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

function Payments({ q }: { q: string }) {
  const list = useApi(["money", "payments"], () => window.api.money.payments());
  const [rows, pager] = usePager<MoneyEntry>((list.data ?? []).filter((p) => p.party.toLowerCase().includes(q)));
  return (
    <section className="card">
      {!list.data ? (
        <p className="note p-5">{list.error?.message ?? "Loading…"}</p>
      ) : (
        <Table head={["Name", "Date", "Paid by", ">Amount", ""]} empty={q ? "No payment matches" : "No payments yet"} emptyMore="Receive money from a customer, or pay a wholesaler, and it shows here.">
          {rows.map((p) => (
            <ClickRow key={p.id} onOpen={() => editPayment(p.id)} label={`Payment, ${p.party}`}>
              <td>
                <Link to={p.kind === "customer" ? `/customers/${p.partyId}` : `/wholesalers/${p.partyId}`} className="font-bold hover:underline">
                  {p.party}
                </Link>
                <span className="sub">
                  {p.moneyIn ? "Money in" : "Money out"}
                  {p.taxDeducted ? `, ${formatRs(p.taxDeducted)} tax deducted` : ""}
                  {p.note ? `, ${p.note}` : ""}
                </span>
              </td>
              <td className="whitespace-nowrap">{shortDate(p.date)}</td>
              <td>{METHOD[p.method]}</td>
              <td className="r">
                <b className={p.moneyIn ? "text-ok" : ""}>
                  {p.moneyIn ? "+" : "−"}
                  {formatRs(p.amount)}
                </b>
              </td>
              <td className="r">
                <Acts>
                  <EditAct what="payment" onClick={() => editPayment(p.id)} />
                  <DeleteAct what="payment" onClick={() => deletePayment(p)} />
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
