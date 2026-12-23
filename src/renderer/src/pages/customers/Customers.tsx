import { useNavigate } from "react-router";
import { Plus } from "lucide-react";
import type { CustomerRow } from "@shared/api";
import { formatRs } from "@shared/money";
import { customerForm } from "../../components/CustomerForm";
import { Acts, Chips, DeleteAct, EditAct, OwesYou, SearchBox, shortDate, TYPE_LABEL, usePager, useUrl } from "../../components/Kit";
import { PageHead } from "../../components/Layout";
import { receivePayment } from "../../components/MoneyForms";
import { ClickRow, Table } from "../../components/StockUi";
import { deleteCustomer } from "../../lib/people";
import { useApi } from "../../lib/query";

const SHOW = [
  ["all", "All"],
  ["hospital", "Hospitals"],
  ["pharmacy", "Pharmacies"],
  ["person", "People"],
  ["owe", "Owe you money"],
] as const;
type Show = (typeof SHOW)[number][0];

/** Customers, the ones who owe the most first. */
export function Customers() {
  const { sp, patch } = useUrl();
  const list = useApi(["customers", "list"], () => window.api.customers.list());
  const q = sp.get("q") ?? "";
  const show: Show = SHOW.find((s) => s[0] === sp.get("show"))?.[0] ?? "all";
  const all = (list.data ?? []).filter((c) => !c.isWalkIn);
  const ql = q.trim().toLowerCase();
  const rows = all
    .filter((c) => (show === "all" || c.type === show || (show === "owe" && c.balance > 0)) && `${c.name} ${c.phone} ${c.whatsapp} ${c.location}`.toLowerCase().includes(ql))
    .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));
  const add = (
    <button type="button" className="btn btn-accent" onClick={() => customerForm(null)}>
      <Plus size={18} strokeWidth={1.75} aria-hidden /> Add customer
    </button>
  );
  return (
    <>
      <PageHead title="Customers" sub={list.data ? `They owe you ${formatRs(all.reduce((s, c) => s + Math.max(0, c.balance), 0))}` : undefined}>
        {add}
      </PageHead>
      <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder="Search name, phone or place" />
      <Chips label="Which customers" items={SHOW.map(([k, l]) => [k, l] as [Show, string])} value={show} onChange={(k) => patch({ show: k === "all" ? null : k })} />
      <section className="card">{list.data ? <List key={`${ql}|${show}`} rows={rows} add={add} /> : <p className="note p-5">{list.error?.message ?? "Loading…"}</p>}</section>
    </>
  );
}

function List({ rows, add }: { rows: CustomerRow[]; add: React.ReactNode }) {
  const nav = useNavigate();
  const [shown, pager] = usePager(rows);
  const none = <span className="text-muted">None</span>;
  return (
    <>
      <Table head={["Customer", "Phone", "Last bill", ">Owes you", ""]} empty="No customers here" emptyMore={<span className="mt-2">{add}</span>}>
        {shown.map((c) => (
          <ClickRow key={c.id} onOpen={() => nav(`/customers/${c.id}`)} label={c.name}>
            <td>
              <b>{c.name}</b>
              <span className="sub">
                {TYPE_LABEL[c.type]}
                {c.location ? `, ${c.location}` : ""}
              </span>
            </td>
            <td className="whitespace-nowrap">{c.phone || none}</td>
            <td className="whitespace-nowrap">{c.lastBill ? shortDate(c.lastBill) : none}</td>
            <td className="r">
              <OwesYou n={c.balance} />
              {c.pastDue > 0 ? <span className="sub !text-bad">{formatRs(c.pastDue)} past due</span> : null}
            </td>
            <td className="r">
              <Acts>
                <button type="button" className="btn btn-outline" onClick={() => receivePayment(c.id)} aria-label={`Receive payment from ${c.name}`}>
                  Receive
                </button>
                <EditAct what={c.name} onClick={() => customerForm(c.id)} />
                <DeleteAct what={c.name} onClick={() => deleteCustomer(c)} />
              </Acts>
            </td>
          </ClickRow>
        ))}
      </Table>
      {pager}
    </>
  );
}
