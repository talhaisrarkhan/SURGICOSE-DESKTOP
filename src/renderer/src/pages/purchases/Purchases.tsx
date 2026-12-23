import { Link, useNavigate } from "react-router";
import { Building2, Plus } from "lucide-react";
import type { PoRow, SupplierCard, SupplierReturnRow } from "@shared/api";
import { formatRs } from "@shared/money";
import { Acts, DeleteAct, EditAct, SearchBox, shortDate, Tabs, usePager, useUrl, YouOwe } from "../../components/Kit";
import { PageHead } from "../../components/Layout";
import { paySupplier, supplierForm } from "../../components/MoneyForms";
import { deleteSentBack, sendBackForm } from "../../components/StockForms";
import { Chip, ClickRow, Table } from "../../components/StockUi";
import { deleteSupplier } from "../../lib/people";
import { deletePurchase } from "../../lib/purchases";
import { useApi } from "../../lib/query";

const TABS = [
  ["list", "Purchases"],
  ["wholesalers", "Wholesalers"],
  ["sent", "Sent back"],
] as const;
type Tab = (typeof TABS)[number][0];

/** What you buy, and who you buy it from. */
export function Purchases() {
  const { sp, patch } = useUrl();
  const view = useApi(["purchases", "view"], () => window.api.purchases.view());
  const tab: Tab = TABS.find((t) => t[0] === sp.get("tab"))?.[0] ?? "list";
  const q = sp.get("q") ?? "";
  const has = (...xs: string[]) => xs.join(" ").toLowerCase().includes(q.trim().toLowerCase());
  const d = view.data;
  return (
    <>
      <PageHead title="Purchases" sub="What you buy, and who you buy it from">
        <button type="button" className="btn btn-outline" onClick={() => supplierForm(null)}>
          <Building2 size={18} strokeWidth={1.75} aria-hidden /> Add wholesaler
        </button>
        <Link to="/purchases/edit" className="btn btn-accent">
          <Plus size={18} strokeWidth={1.75} aria-hidden /> New purchase
        </Link>
      </PageHead>
      <Tabs label="Purchases" items={TABS.map(([k, l]) => [k, l] as [Tab, string])} value={tab} onChange={(t) => patch({ tab: t === "list" ? null : t, q: null })} />
      <SearchBox value={q} onChange={(v) => patch({ q: v })} placeholder={tab === "wholesalers" ? "Search wholesalers" : "Search bill, wholesaler or item"} />
      <section className="card">
        {!d ? (
          <p className="note p-5">{view.error?.message ?? "Loading…"}</p>
        ) : tab === "list" ? (
          // What is still on the way comes first: it needs receiving.
          <Orders
            key={q}
            rows={d.orders
              .filter((o) => has(o.number, o.billRef, o.supplierName, o.products))
              .sort((a, b) => (a.status !== b.status ? (a.status === "ordered" ? -1 : 1) : (b.receivedDate ?? b.date).localeCompare(a.receivedDate ?? a.date)))}
          />
        ) : tab === "wholesalers" ? (
          <Wholesalers key={q} rows={d.suppliers.filter((s) => !s.deleted && has(s.name, s.phone, s.address))} />
        ) : (
          <SentBack key={q} rows={d.returns.filter((r) => has(r.supplierName, r.note, ...r.lines.map((l) => l.name)))} />
        )}
      </section>
    </>
  );
}

function Orders({ rows }: { rows: PoRow[] }) {
  const nav = useNavigate();
  const [shown, pager] = usePager(rows);
  return (
    <>
      <Table
        head={["Purchase", "Date", "Items", "Status", ">Total", ""]}
        empty="No purchases yet"
        emptyMore={
          <Link to="/purchases/edit" className="btn btn-accent mt-2">
            <Plus size={18} strokeWidth={1.75} aria-hidden /> New purchase
          </Link>
        }
      >
        {shown.map((o) => (
          <ClickRow key={o.id} onOpen={() => nav(`/purchases/${o.id}`)} label={`Purchase ${o.billRef || o.number}, ${o.supplierName}`}>
            <td>
              <b>{o.supplierName}</b>
              <span className="sub">{o.billRef || o.number}</span>
            </td>
            <td className="whitespace-nowrap">{shortDate(o.receivedDate ?? o.date)}</td>
            <td>{o.items}</td>
            <td>{o.status === "received" ? <Chip kind="ok">Received</Chip> : <Chip kind="warn">On the way</Chip>}</td>
            <td className="r">
              <b>{formatRs(o.total)}</b>
            </td>
            <td className="r">
              <Acts>
                {o.status === "ordered" ? (
                  <Link to={`/purchases/edit/${o.id}?arrived=1`} className="btn btn-accent" aria-label={`Receive ${o.number}`}>
                    Receive
                  </Link>
                ) : null}
                <EditAct what={o.number} onClick={() => nav(`/purchases/edit/${o.id}`)} />
                <DeleteAct what={o.number} onClick={() => deletePurchase({ id: o.id, name: o.billRef || o.number, received: o.status === "received" })} />
              </Acts>
            </td>
          </ClickRow>
        ))}
      </Table>
      {pager}
    </>
  );
}

function Wholesalers({ rows }: { rows: SupplierCard[] }) {
  const nav = useNavigate();
  const [shown, pager] = usePager(rows);
  const none = <span className="text-muted">None</span>;
  return (
    <>
      <Table
        head={["Wholesaler", "Phone", "Last purchase", ">You owe", ""]}
        empty="No wholesalers"
        emptyMore={
          <button type="button" className="btn btn-accent mt-2" onClick={() => supplierForm(null)}>
            <Plus size={18} strokeWidth={1.75} aria-hidden /> Add wholesaler
          </button>
        }
      >
        {shown.map((s) => (
          <ClickRow key={s.id} onOpen={() => nav(`/wholesalers/${s.id}`)} label={s.name}>
            <td>
              <b>{s.name}</b>
              <span className="sub">{s.address}</span>
            </td>
            <td className="whitespace-nowrap">{s.phone || none}</td>
            <td className="whitespace-nowrap">{s.lastPurchase ? shortDate(s.lastPurchase) : none}</td>
            <td className="r">
              <YouOwe n={s.owed} />
            </td>
            <td className="r">
              <Acts>
                <button type="button" className="btn btn-outline" onClick={() => paySupplier(s.id)} aria-label={`Pay ${s.name}`}>
                  Pay
                </button>
                <EditAct what={s.name} onClick={() => supplierForm(s)} />
                <DeleteAct what={s.name} onClick={() => deleteSupplier(s)} />
              </Acts>
            </td>
          </ClickRow>
        ))}
      </Table>
      {pager}
    </>
  );
}

function SentBack({ rows }: { rows: SupplierReturnRow[] }) {
  const [shown, pager] = usePager(rows);
  const edit = (r: SupplierReturnRow) => sendBackForm({ id: r.supplierId, name: r.supplierName }, r);
  return (
    <>
      <Table head={["Wholesaler", "Date", "Items", ">Amount", ""]} empty="Nothing sent back" emptyMore="Open a wholesaler and choose Send stock back.">
        {shown.map((r) => (
          <ClickRow key={r.id} onOpen={() => edit(r)} label={`Sent back to ${r.supplierName}`}>
            <td>
              <b>{r.supplierName}</b>
              <span className="sub">{r.note}</span>
            </td>
            <td className="whitespace-nowrap">{shortDate(r.date)}</td>
            <td>
              {r.lines.map((l) => (
                <span key={l.batchId} className="block">
                  {l.qty} × {l.name}
                </span>
              ))}
            </td>
            <td className="r">
              <b>{formatRs(r.total)}</b>
            </td>
            <td className="r">
              <Acts>
                <EditAct what="return" onClick={() => edit(r)} />
                <DeleteAct what="return" onClick={() => deleteSentBack(r.id)} />
              </Acts>
            </td>
          </ClickRow>
        ))}
      </Table>
      {pager}
    </>
  );
}
