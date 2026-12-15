import { useEffect, useRef, useState } from "react";
import { warrantyNotes, warrantyStatement } from "@shared/warranty";
import { Link, useParams, useSearchParams } from "react-router";
import { ArrowLeft, Copy, FileDown, Printer, Undo2 } from "lucide-react";
import type { BillDetail, SettingsView } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { refundShare } from "@shared/sale";
import { NOT_RECORDED } from "@shared/stock";
import { billText, paidByText } from "@shared/whatsapp";
import { Modal } from "../../components/Modal";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

/** A saved bill (brief §6.3): the A4 invoice, print, PDF, WhatsApp text and returns. */
export function Bill() {
  const { id = "" } = useParams();
  const bill = useApi(["sales", "bill", id], () => window.api.sales.bill(id));
  const biz = useApi(["settings"], () => window.api.settings.get());
  if (bill.data === null) return <p className="note">This bill was not found.</p>;
  if (!bill.data || !biz.data) return <p className="note">{bill.error?.message ?? biz.error?.message ?? "Loading…"}</p>;
  return <BillView s={bill.data} biz={biz.data} />;
}

async function printPage(silent: boolean) {
  try {
    const r = await window.api.print.page({ silent });
    if (r) toast(r.message);
  } catch (e) {
    toast((e as Error).message, true);
  }
}

function BillView({ s, biz }: { s: BillDetail; biz: SettingsView }) {
  const [sp, setSp] = useSearchParams();
  const taxInvoice = s.tax > 0;
  const canReturn = s.lines.some((l) => l.returned < l.qty);
  const amount = (l: BillDetail["lines"][number]) => l.qty * l.unitPrice;

  // "Print the bill when it is saved": print once, then drop the flag so a reload doesn't reprint.
  const printed = useRef(false);
  useEffect(() => {
    if (sp.get("print") !== "1" || printed.current) return;
    printed.current = true;
    setSp({}, { replace: true });
    const t = setTimeout(() => void printPage(true), 300);
    return () => clearTimeout(t);
  }, [sp, setSp]);

  // Ctrl+P prints.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void printPage(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function pdf() {
    try {
      const r = await window.api.print.pdf(s.invoiceNo);
      if (r) toast(`Saved ${r.path}`);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  async function copy() {
    await window.api.app.copy(billText(biz, s, formatDate));
    toast("Bill copied. Paste it in WhatsApp.");
  }

  return (
    <>
      <header className="page-head no-print">
        <Link to="/sale" className="btn btn-outline">
          <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> New sale
        </Link>
        <div className="flex flex-wrap gap-2.5">
          <button type="button" className="btn btn-outline" onClick={() => void printPage(false)} title="Ctrl+P">
            <Printer size={16} strokeWidth={1.5} aria-hidden /> Print
          </button>
          <button type="button" className="btn btn-outline" onClick={() => void pdf()}>
            <FileDown size={16} strokeWidth={1.5} aria-hidden /> Save as PDF
          </button>
          <button type="button" className="btn btn-outline" onClick={() => void copy()}>
            <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy for WhatsApp
          </button>
          {canReturn ? (
            <button type="button" className="btn btn-primary" onClick={() => setSp({ return: "1" })}>
              <Undo2 size={16} strokeWidth={1.5} aria-hidden /> Return items
            </button>
          ) : null}
        </div>
      </header>

      <article className="bill card mx-auto w-full max-w-[820px] p-12" aria-label={`Bill ${s.invoiceNo}`}>
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div>
            <h1 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">{biz.businessName}</h1>
            {biz.address ? <p className="m-0 mt-1 text-[13px] text-muted">{biz.address}</p> : null}
            {biz.phone ? <p className="m-0 text-[13px] text-muted">{biz.phone}</p> : null}
          </div>
          <div className="text-right">
            <p className="m-0 text-[13px] uppercase tracking-[.08em] text-muted">{taxInvoice ? "Sales tax invoice" : "Bill"}</p>
            <p className="m-0 font-mono text-[20px]">{s.invoiceNo}</p>
            <p className="m-0 text-[13px]">{formatDate(s.date)}</p>
          </div>
        </div>
        <div className="mt-6 border-t border-line pt-4">
          <p className="m-0 text-[12px] text-muted">Bill to</p>
          <p className="m-0 font-semibold">{s.customer.name}</p>
          {s.customer.location ? <p className="m-0 text-[13px] text-muted">{s.customer.location}</p> : null}
        </div>
        <div className="table-scroll mt-5">
          <table className="tbl">
            <thead>
              <tr>
                <th>Item</th>
                <th>Batch</th>
                <th>Expiry</th>
                <th className="r">Qty</th>
                <th className="r">Rate</th>
                <th className="r">Amount</th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((l) => (
                <tr key={l.id}>
                  <td>
                    {l.name} <span className="text-muted">{l.unit}</span>
                    {l.returned ? <small className="block text-bad">{l.returned} returned</small> : null}
                  </td>
                  <td className={`font-mono text-[13px] ${l.batchNo === NOT_RECORDED ? "text-muted" : ""}`}>{l.batchNo}</td>
                  <td className="whitespace-nowrap">{l.expiryDate ? formatDate(l.expiryDate) : "-"}</td>
                  <td className="r">{l.qty}</td>
                  <td className="r">{formatRs(l.unitPrice)}</td>
                  <td className="r">{formatRs(amount(l))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ml-auto mt-5 grid w-full max-w-[340px] grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 text-[14px]">
          <dt>Subtotal</dt>
          <dd className="m-0 text-right">{formatRs(s.subtotal)}</dd>
          {s.discount ? (
            <>
              <dt>Discount</dt>
              <dd className="m-0 text-right">-{formatRs(s.discount)}</dd>
            </>
          ) : null}
          {taxInvoice ? (
            <>
              <dt>Sales tax</dt>
              <dd className="m-0 text-right">{formatRs(s.tax)}</dd>
            </>
          ) : null}
          <dt className="border-t border-line pt-1.5 text-[17px] font-semibold">Total</dt>
          <dd className="m-0 border-t border-line pt-1.5 text-right text-[17px] font-semibold">{formatRs(s.total)}</dd>
          <dt className="text-muted">{s.paymentMethod === "credit" ? "Advance paid" : "Paid"}</dt>
          <dd className="m-0 text-right text-muted">
            {formatRs(s.paidAtSale)} {s.paymentMethod === "credit" ? "(on credit)" : `by ${paidByText(s.paymentMethod)}`}
          </dd>
          {s.returnedTotal ? (
            <>
              <dt className="text-muted">Returned</dt>
              <dd className="m-0 text-right text-muted">-{formatRs(s.returnedTotal)}</dd>
            </>
          ) : null}
          {s.balance !== null ? (
            <>
              <dt className="font-medium">Balance today</dt>
              <dd className="m-0 text-right font-medium">{formatRs(s.balance)}</dd>
            </>
          ) : null}
        </dl>
        {taxInvoice ? (
          <div className="mt-6 grid grid-cols-[1fr_96px] items-center gap-4 rounded-2xl border border-dashed border-line p-4 text-[13px] text-muted">
            <span>FBR invoice number: ____________________</span>
            <span className="grid aspect-square place-items-center rounded-lg border border-line text-[11px]">FBR QR</span>
          </div>
        ) : null}
        {s.note ? <p className="mt-5 text-[13px]">Note: {s.note}</p> : null}
        <Warranty biz={biz} />
        <p className="mt-8 text-center text-[13px] text-muted">Thank you for your business.</p>
      </article>

      {s.returns.length ? (
        <section className="card mx-auto w-full max-w-[820px] no-print" aria-labelledby="h-returns">
          <h2 id="h-returns" className="card-head m-0">
            Returns on this bill
          </h2>
          <ul className="card-body m-0 grid list-none gap-1.5 p-0 text-[14px]">
            {s.returns.map((r) => (
              <li key={r.id} className="flex justify-between gap-4">
                <span>
                  {formatDate(r.date)}
                  {r.damaged ? <span className="text-bad">, {r.damaged} damaged (written off)</span> : null}
                  {r.note ? <span className="text-muted">, {r.note}</span> : null}
                </span>
                <span>
                  {formatRs(r.total)}
                  {r.cashRefund ? <span className="text-muted"> (paid back by {paidByText(r.refundMethod ?? "cash")})</span> : <span className="text-muted"> (off the balance)</span>}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {sp.get("return") === "1" && canReturn ? <ReturnModal s={s} onClose={() => setSp({}, { replace: true })} /> : null}
    </>
  );
}

function ReturnModal({ s, onClose }: { s: BillDetail; onClose: () => void }) {
  const [qty, setQty] = useState<Record<string, number>>({});
  const [damaged, setDamaged] = useState<Record<string, boolean>>({});
  const [method, setMethod] = useState<"cash" | "jazzcash" | "bank">("cash");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const lines = s.lines.filter((l) => l.returned < l.qty);
  const walkIn = s.customer.isWalkIn;
  const refund = lines.reduce((sum, l) => sum + (qty[l.id] ? refundShare(l.qty * l.unitPrice - l.lineDiscount + l.lineTax, l.qty, l.returned, qty[l.id]!) : 0), 0);

  async function save() {
    setSaving(true);
    try {
      const r = await window.api.sales.returnItems({
        saleId: s.id,
        lines: lines.filter((l) => qty[l.id]).map((l) => ({ saleLineId: l.id, qty: String(qty[l.id]), damaged: !!damaged[l.id] })),
        refundMethod: method,
        note,
      });
      toast(r.message);
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Return items from ${s.invoiceNo}`}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="mr-auto text-[15px]">
            {walkIn ? "Cash back" : "Taken off balance"} <b>{formatRs(refund)}</b>
          </span>
          <button type="button" className="btn btn-accent" disabled={saving || !Object.values(qty).some(Boolean)} onClick={() => void save()}>
            {saving ? "Saving…" : "Save return"}
          </button>
        </>
      }
    >
      <p className="note mb-3">
        Items in good condition go back on the shelf, in the same batch. Damaged items are written off: they are not sold again and count as a loss in reports.{" "}
        {walkIn ? "Give the money back to the customer." : `${s.customer.name}'s balance goes down by the amount shown.`}
      </p>
      <div className="table-scroll -mx-6">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th>Batch</th>
              <th className="r">Can return</th>
              <th className="r">Returning</th>
              <th>Condition</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => {
              const left = l.qty - l.returned;
              return (
                <tr key={l.id}>
                  <td>{l.name}</td>
                  <td className="font-mono text-[13px]">{l.batchNo}</td>
                  <td className="r">{left}</td>
                  <td className="r">
                    <input
                      className="input w-20 text-right"
                      inputMode="numeric"
                      aria-label={`Return quantity of ${l.name}`}
                      value={qty[l.id] || ""}
                      placeholder="0"
                      onChange={(e) => setQty((m) => ({ ...m, [l.id]: Math.min(left, Number(e.target.value.replace(/\D/g, "")) || 0) }))}
                    />
                  </td>
                  <td>
                    <select
                      className="input"
                      aria-label={`Condition of returned ${l.name}`}
                      value={damaged[l.id] ? "damaged" : "shelf"}
                      onChange={(e) => setDamaged((m) => ({ ...m, [l.id]: e.target.value === "damaged" }))}
                    >
                      <option value="shelf">Back on shelf</option>
                      <option value="damaged">Damaged, write off</option>
                    </select>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {walkIn ? (
        <fieldset className="m-0 mt-3 border-0 p-0">
          <legend className="mb-1.5 text-[13px] text-muted">Money given back by</legend>
          <div className="flex flex-wrap gap-2">
            {(["cash", "jazzcash", "bank"] as const).map((m) => (
              <label key={m} className="flex min-h-11 items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                <input type="radio" name="refund" checked={method === m} onChange={() => setMethod(m)} />
                {m === "cash" ? "Cash" : m === "jazzcash" ? "JazzCash" : "Bank"}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      <label className="field mt-3">
        <span>Reason or note</span>
        <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </label>
    </Modal>
  );
}

/** The drug warranty (Drugs Act 1976, section 23), set in Settings. Nothing prints until a person is set. */
function Warranty({ biz }: { biz: SettingsView }) {
  const statement = warrantyStatement({ name: biz.warrantyName, fatherName: biz.warrantyFather, cnic: biz.warrantyCnic }, { name: biz.businessName, address: biz.address });
  if (!statement) return null;
  return (
    <section className="warranty mt-6 border-t border-line pt-4 text-[11.5px] leading-snug" aria-label="Warranty">
      <p className="m-0 font-semibold italic">Warranty</p>
      <p className="m-0 mt-1">{statement}</p>
      {warrantyNotes(biz.warrantyNotes).map((n) => (
        <p key={n} className="m-0 mt-1">
          <span className="font-semibold">Note:</span> {n}
        </p>
      ))}
      <div className="mt-6 flex justify-end">
        <p className="m-0 w-[220px] border-t border-ink pt-1 text-center">
          {biz.warrantyName}
          <br />
          <span className="text-muted">Signature and stamp</span>
        </p>
      </div>
    </section>
  );
}
