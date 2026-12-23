import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { Copy, FileDown, Image, MessageCircle, Pencil, Printer, Trash2, Undo2, type LucideIcon } from "lucide-react";
import type { BillDetail, SettingsView } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { warrantyNotes, warrantyStatement } from "@shared/warranty";
import { DeleteAct, EditAct, Gone, METHOD, shortDate, SubHead } from "../../components/Kit";
import { deleteReturn, editReturnById, returnForm } from "../../components/StockForms";
import { toast } from "../../components/Toaster";
import { batchText, billPicture } from "../../lib/bill-picture";
import { copyBill, deleteBill, editBill } from "../../lib/bills";
import { useApi } from "../../lib/query";

/** A saved bill: the A4 invoice, and everything that can be done with it. */
export function Bill() {
  const { id = "" } = useParams();
  const bill = useApi(["sales", "bill", id], () => window.api.sales.bill(id));
  const biz = useApi(["settings"], () => window.api.settings.get());
  if (bill.data === null) return <Gone what="This bill was deleted" back="/bills" />;
  if (!bill.data || !biz.data) return <p className="note">{bill.error?.message ?? biz.error?.message ?? "Loading…"}</p>;
  return <BillView s={bill.data} biz={biz.data} />;
}

/** Runs a button's work; what goes wrong shows as a red message. */
async function attempt(fn: () => Promise<string | null | undefined>) {
  try {
    const said = await fn();
    if (said) toast(said);
  } catch (e) {
    toast((e as Error).message, true);
  }
}
const printPage = (silent: boolean) => attempt(async () => (await window.api.print.page({ silent }))?.message);

function SideButton({ icon: Icon, children, onClick, kind = "btn-outline", title }: { icon: LucideIcon; children: React.ReactNode; onClick: () => void; kind?: string; title?: string }) {
  return (
    <button type="button" className={`btn ${kind}`} onClick={onClick} title={title}>
      <Icon size={18} strokeWidth={1.75} aria-hidden /> {children}
    </button>
  );
}

function BillView({ s, biz }: { s: BillDetail; biz: SettingsView }) {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const canReturn = s.lines.some((l) => l.returned < l.qty);

  // "Print the bill when it is saved": print once, then drop the flag so a reload doesn't reprint.
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    if (sp.get("return") === "1") {
      done.current = true;
      setSp({}, { replace: true });
      if (canReturn) returnForm(s.id);
    }
    if (sp.get("print") !== "1") return;
    done.current = true;
    setSp({}, { replace: true });
    setTimeout(() => void printPage(true), 300);
  }, [sp, setSp, s.id, canReturn]);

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

  const picture = (then: (png: Uint8Array) => Promise<string | null>) => async () => {
    if (busy) return;
    setBusy(true);
    await attempt(async () => then(await billPicture(s, biz)));
    setBusy(false);
  };

  return (
    <>
      <SubHead back="/bills" backLabel="Bills" title={`Bill ${s.invoiceNo}`} sub={`${s.customer.name}, ${shortDate(s.date)}`} />
      <div className="det">
        <Invoice s={s} biz={biz} />
        <aside className="side no-print" aria-label="What to do with this bill">
          <SideButton icon={Printer} kind="btn-accent" title="Ctrl+P" onClick={() => void printPage(false)}>
            Print
          </SideButton>
          <SideButton
            icon={MessageCircle}
            onClick={() =>
              void picture(async (png) => {
                await window.api.app.copyImage(png);
                return "Bill copied as a picture. Paste it in WhatsApp.";
              })()
            }
          >
            Copy for WhatsApp
          </SideButton>
          <SideButton
            icon={Image}
            onClick={() =>
              void picture(async (png) => {
                const r = await window.api.app.saveImage({ name: s.invoiceNo, png });
                return r && `Saved ${r.path}`;
              })()
            }
          >
            Save picture
          </SideButton>
          <SideButton
            icon={FileDown}
            onClick={() =>
              void attempt(async () => {
                const r = await window.api.print.pdf(s.invoiceNo);
                return r && `Saved ${r.path}`;
              })
            }
          >
            Save as PDF
          </SideButton>
          <SideButton icon={Pencil} onClick={() => void editBill(s.id, nav)}>
            Edit bill
          </SideButton>
          {canReturn ? (
            <SideButton icon={Undo2} onClick={() => returnForm(s.id)}>
              Return items
            </SideButton>
          ) : null}
          <SideButton icon={Copy} onClick={() => copyBill(s, nav)}>
            Make a copy
          </SideButton>
          <SideButton icon={Trash2} kind="btn-outline btn-del" onClick={() => deleteBill({ ...s, customer: s.customer.name, method: s.paymentMethod }, () => nav("/bills"))}>
            Delete bill
          </SideButton>
          <section className="card p-5" aria-label="Profit on this bill">
            <dl className="kv">
              <dt>You paid</dt>
              <dd>{formatRs(s.cost)}</dd>
              <dt>Profit</dt>
              <dd className={s.profit < 0 ? "text-bad" : "text-ok"}>{formatRs(s.profit)}</dd>
            </dl>
            <p className="note mt-2">Only you see this. It isn’t printed.</p>
          </section>
          {s.returns.length ? (
            <section className="card" aria-labelledby="h-returns">
              <h2 id="h-returns" className="card-head m-0">
                Returned
              </h2>
              {s.returns.map((r) => (
                <div key={r.id} className="todo !gap-0">
                  <div>
                    <b className="font-semibold">{formatRs(r.total)}</b>
                    <span className="sub">
                      {shortDate(r.date)}, {r.cashRefund ? `paid back by ${METHOD[r.refundMethod ?? "cash"]}` : "off their balance"}
                      {r.damaged ? <span className="text-bad">, {r.damaged} damaged</span> : null}
                      {r.note ? `, ${r.note}` : ""}
                    </span>
                  </div>
                  <EditAct what="return" onClick={() => editReturnById(s.id, r.id)} />
                  <DeleteAct what="return" onClick={() => deleteReturn(r.id)} />
                </div>
              ))}
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}

/** The page that prints: never the cost, the profit or anything private. */
function Invoice({ s, biz }: { s: BillDetail; biz: SettingsView }) {
  const taxInvoice = s.tax > 0;
  const row = (label: React.ReactNode, value: string, className = "") => (
    <>
      <dt className={className}>{label}</dt>
      <dd className={`num m-0 text-right ${className}`}>{value}</dd>
    </>
  );
  return (
    <article className="bill card p-8" aria-label={`Bill ${s.invoiceNo}`}>
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <h2 className="m-0 text-[26px] font-semibold tracking-[-0.02em]">{biz.businessName}</h2>
          {biz.address ? <p className="m-0 mt-1 text-[14px] text-muted">{biz.address}</p> : null}
          {biz.phone ? <p className="m-0 text-[14px] text-muted">{biz.phone}</p> : null}
        </div>
        <div className="text-right">
          <b className="text-[17px]">
            {taxInvoice ? "Sales tax invoice" : "Bill"} {s.invoiceNo}
          </b>
          <p className="m-0 text-[14px] text-muted">{formatDate(s.date)}</p>
          <p className="m-0 text-[14px] text-muted">{METHOD[s.paymentMethod]}</p>
        </div>
      </div>
      <p className="m-0 mt-5">
        <span className="text-muted">Bill to</span> <b>{s.customer.name}</b>
        {s.customer.location ? `, ${s.customer.location}` : ""}
        {s.customer.phone ? `, ${s.customer.phone}` : ""}
      </p>
      <div className="table-scroll mt-4">
        <table className="tbl">
          <thead>
            <tr>
              <th>Item</th>
              <th>Batch and expiry</th>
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
                <td>{batchText(l) || "-"}</td>
                <td className="r">{l.qty}</td>
                <td className="r">{formatRs(l.unitPrice)}</td>
                <td className="r">{formatRs(l.qty * l.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="ml-auto mt-4 grid w-full max-w-[340px] grid-cols-[1fr_auto] gap-y-1.5 text-[15px]">
        {s.discount || s.tax ? row("Subtotal", formatRs(s.subtotal)) : null}
        {s.discount ? row("Discount", `-${formatRs(s.discount)}`) : null}
        {s.tax ? row("Sales tax", formatRs(s.tax)) : null}
        {row("Total", formatRs(s.total), "border-t border-ink pt-1.5 text-[20px] font-semibold")}
        {s.paymentMethod === "credit" ? row("Paid now", formatRs(s.paidAtSale)) : null}
        {s.paymentMethod === "credit" ? row("On credit", formatRs(s.total - s.paidAtSale), "font-semibold") : null}
        {s.returnedTotal ? row("Returned", `-${formatRs(s.returnedTotal)}`, "text-muted") : null}
        {s.balance ? row(s.balance > 0 ? "Balance today" : "Advance today", formatRs(Math.abs(s.balance)), "font-semibold") : null}
      </dl>
      {taxInvoice ? (
        <div className="mt-6 grid grid-cols-[1fr_96px] items-center gap-4 rounded-2xl border border-dashed border-line p-4 text-[13px] text-muted">
          <span>FBR invoice number: ____________________</span>
          <span className="grid aspect-square place-items-center rounded-lg border border-line text-[11px]">FBR QR</span>
        </div>
      ) : null}
      {s.note ? <p className="mt-5 text-[14px] text-muted">Note: {s.note}</p> : null}
      <Warranty biz={biz} />
    </article>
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
      <ul className="m-0 mt-1 list-disc pl-5">
        {warrantyNotes(biz.warrantyNotes).map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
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
