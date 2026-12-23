import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, Copy, PackageX, Pencil, ScanLine, Tags } from "lucide-react";
import type { Trace as TraceData, TraceBatch, TraceStatus } from "@shared/api";
import { formatDate, today } from "@shared/dates";
import { expiryState } from "@shared/stock";
import { recallText, STATUS_LABEL } from "@shared/trace";
import { SubHead } from "../../components/Kit";
import { editBatchForm, takeOffShelf } from "../../components/StockForms";
import { ActionButton, Chip, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

const statusChip = (s: TraceStatus) => <Chip kind={s === "for_sale" ? "ok" : s === "sold_out" ? undefined : s === "expired" || s === "stopped" ? "bad" : "warn"}>{STATUS_LABEL[s]}</Chip>;

/**
 * Batch trace (brief §6.8). ?b=<batchId> opens one batch; ?q= is the search. Enter (a scanner
 * sends Enter) searches; one matching batch opens straight away.
 */
export function Trace() {
  const [sp, setSp] = useSearchParams();
  const b = sp.get("b");
  const q = sp.get("q") ?? "";
  const [text, setText] = useState(q);
  useEffect(() => setText(q), [q]);
  const go = (p: Record<string, string>) => setSp(p, { replace: false });

  return (
    <>
      <SubHead back="/inventory?tab=batches" backLabel="Batches" title="Batch trace" sub="Find who received a batch, stop or release it, and print labels.">
        <Link to="/trace/labels" className="btn btn-outline">
          <Tags size={16} strokeWidth={1.5} aria-hidden /> All labels
        </Link>
      </SubHead>
      <div className="flex flex-wrap items-center gap-2.5">
        <form
          className="relative block w-[420px]"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) go({ q: text.trim() });
          }}
        >
          <label>
            <span className="sr-only">Type or scan a batch number</span>
            <ScanLine size={16} strokeWidth={1.5} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
            <input className="input !pl-10" type="search" autoFocus={!b} placeholder="Type or scan a batch number" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} />
          </label>
        </form>
        {b || q ? (
          <button type="button" className="btn btn-outline" onClick={() => go({})}>
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> All batches
          </button>
        ) : null}
      </div>
      {b ? <BatchView key={b} id={b} /> : q ? <SearchView key={q} q={q} open={(id) => go({ b: id })} /> : <Home open={(id) => go({ b: id })} />}
    </>
  );
}

function BatchTable({ rows, empty, actions }: { rows: TraceBatch[]; empty: string; actions: (b: TraceBatch) => React.ReactNode }) {
  const now = today();
  return (
    <Table head={["Item", "Batch", "Expiry", ">In stock", ""]} empty={empty}>
      {rows.map((b) => {
        const ex = expiryState(b.expiryDate, now);
        return (
          <tr key={b.id}>
            <td>
              {b.productName} <span className="text-muted">{b.unit}</span>
            </td>
            <td className="font-mono text-[13px]">{b.batchNo}</td>
            <td className={`whitespace-nowrap ${ex === "expired" ? "text-bad" : ex === "expiring" ? "text-warn" : ""}`}>{b.expiryDate ? formatDate(b.expiryDate) : "-"}</td>
            <td className="r">{b.qtyOnHand}</td>
            <td className="r whitespace-nowrap">
              <div className="inline-flex gap-2">{actions(b)}</div>
            </td>
          </tr>
        );
      })}
    </Table>
  );
}

const traceButton = (open: (id: string) => void) => (b: TraceBatch) => (
  <button type="button" className="btn btn-outline" onClick={() => open(b.id)} aria-label={`Trace ${b.productName} batch ${b.batchNo}`}>
    Trace
  </button>
);

function Home({ open }: { open: (id: string) => void }) {
  const h = useApi(["trace", "home"], () => window.api.trace.home());
  if (!h.data) return <p className="note">{h.error?.message ?? "Loading…"}</p>;
  const { stopped, inStock } = h.data;
  return (
    <>
      {stopped.length ? (
        <section className="card" aria-labelledby="h-stopped">
          <h2 id="h-stopped" className="card-head m-0">
            Sale stopped ({stopped.length})
          </h2>
          <BatchTable
            rows={stopped}
            empty=""
            actions={(b) => (
              <>
                {traceButton(open)(b)}
                <ActionButton run={() => window.api.inventory.releaseSale(b.id)} label="Release" confirm="Confirm release" />
                <button type="button" className="btn btn-outline btn-del" onClick={() => takeOffShelf(b)}>
                  Take off shelf
                </button>
              </>
            )}
          />
        </section>
      ) : null}
      <section className="card" aria-labelledby="h-instock">
        <h2 id="h-instock" className="card-head m-0">
          In stock, earliest expiry first
        </h2>
        <BatchTable rows={inStock} empty="Nothing in stock" actions={traceButton(open)} />
      </section>
    </>
  );
}

function SearchView({ q, open }: { q: string; open: (id: string) => void }) {
  const r = useApi(["trace", "search", q], () => window.api.trace.search(q));
  if (!r.data) return <p className="note">{r.error?.message ?? "Searching…"}</p>;
  if ("trace" in r.data) return <TraceView tr={r.data.trace} />;
  const rows = r.data.results;
  return (
    <section className="card" aria-labelledby="h-results">
      <h2 id="h-results" className="card-head m-0">
        {rows.length ? `Batches matching "${q}"` : `No batch matches "${q}"`}
      </h2>
      {rows.length ? <BatchTable rows={rows} empty="" actions={traceButton(open)} /> : null}
    </section>
  );
}

function BatchView({ id }: { id: string }) {
  const r = useApi(["trace", "batch", id], () => window.api.trace.batch(id));
  if (!r.data) return <p className="note">{r.error?.message ?? "Loading…"}</p>;
  return <TraceView tr={r.data} />;
}

function TraceView({ tr }: { tr: TraceData }) {
  const biz = useApi(["settings"], () => window.api.settings.get());
  const b = tr.batch;
  const src = tr.sources[0];
  async function copyRecall() {
    await window.api.app.copy(recallText(tr, biz.data?.businessName ?? ""));
    toast("Recall list copied. Paste it in WhatsApp.");
  }
  return (
    <section className="grid gap-3.5" aria-label={`Batch ${b.batchNo}`}>
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="m-0 text-xl font-semibold">
          {b.productName} <span className="font-mono text-[15px] font-normal text-muted">batch {b.batchNo}</span>
        </h2>
        {statusChip(tr.status)}
      </div>
      <section className="kpis" aria-label="Batch summary">
        <div className="kpi">
          <span>Came from</span>
          <b className="!text-base">{src?.supplier ?? "Opening stock"}</b>
          {src?.poNumber ? (
            <small className="text-muted">
              {src.poNumber}
              {src.billRef ? `, bill ${src.billRef}` : ""}
              {src.date ? `, ${formatDate(src.date)}` : ""}
            </small>
          ) : null}
        </div>
        <div className="kpi">
          <span>Expiry</span>
          <b className="!text-base">{b.expiryDate ? formatDate(b.expiryDate) : "Not recorded"}</b>
          <small className="text-muted">{STATUS_LABEL[tr.status]}</small>
        </div>
        <div className="kpi">
          <span>Still in stock</span>
          <b>{tr.inStock}</b>
          <small className="text-muted">{b.unit}</small>
        </div>
        <div className="kpi">
          <span>Sent out</span>
          <b>{tr.sentOut}</b>
          <small className="text-muted">
            {tr.recipients.length} customer{tr.recipients.length === 1 ? "" : "s"}
          </small>
        </div>
      </section>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" className="btn btn-outline" onClick={() => void copyRecall()}>
          <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy recall list
        </button>
        <Link to={`/trace/labels?b=${b.id}`} className="btn btn-outline">
          <Tags size={16} strokeWidth={1.5} aria-hidden /> Labels
        </Link>
        <button type="button" className="btn btn-outline" onClick={() => editBatchForm(b)}>
          <Pencil size={16} strokeWidth={1.5} aria-hidden /> Edit batch
        </button>
        {b.qtyOnHand > 0 ? (
          <button type="button" className="btn btn-outline btn-del" onClick={() => takeOffShelf(b)}>
            <PackageX size={16} strokeWidth={1.5} aria-hidden /> Take off shelf
          </button>
        ) : null}
        {tr.releaseId ? <ActionButton run={() => window.api.inventory.releaseSale(tr.releaseId!)} label="Release for sale" className="btn btn-accent" /> : null}
        {tr.stopId && !tr.releaseId ? <ActionButton run={() => window.api.inventory.stopSale(tr.stopId!)} label="Stop sale of batch" confirm="Press again to stop sale" className="btn btn-accent" /> : null}
      </div>
      <section className="card" aria-labelledby="h-who">
        <h3 id="h-who" className="card-head m-0 text-[15px]">
          Who received this batch
        </h3>
        <Table head={["Customer", "Contact", ">Qty", "Bills"]} empty="Nobody has received this batch yet">
          {tr.recipients.map((r) => (
            <tr key={r.customerId}>
              <td>
                {r.isWalkIn ? (
                  <span className="text-muted">{r.customer}</span>
                ) : (
                  <Link to={`/customers/${r.customerId}`} className="underline-offset-4 hover:underline">
                    {r.customer}
                  </Link>
                )}
              </td>
              <td className="whitespace-nowrap">{r.phone || <span className="text-muted">-</span>}</td>
              <td className="r">{r.qty}</td>
              <td>
                <span className="flex flex-wrap gap-x-2.5">
                  {r.bills.map((x) => (
                    <Link key={x.saleId} to={`/bills/${x.saleId}`} className="font-mono text-[13px] underline-offset-4 hover:underline" title={formatDate(x.date)}>
                      {x.invoiceNo}
                    </Link>
                  ))}
                </span>
              </td>
            </tr>
          ))}
        </Table>
      </section>
      {tr.rows.length > 1 ? (
        <p className="note">
          This batch number came in {tr.rows.length} times; the figures above add them up. Stop sale and release apply to all of them.
        </p>
      ) : null}
    </section>
  );
}
