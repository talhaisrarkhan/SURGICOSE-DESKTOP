import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { ArrowLeft, Printer } from "lucide-react";
import { canEncode128 } from "@shared/code128";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { Barcode } from "../../components/Barcode";
import { PageHead } from "../../components/Layout";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

/**
 * Labels (brief §6.9): one per sellable batch, with a Code 128 barcode of SKU/BATCHNO.
 * ?b=<batchId> only that batch, ?p=<productId> only that product. Always prints through the
 * print dialog, where the A4 sticker sheet or the label printer is chosen.
 */
export function Labels() {
  const [sp, setSp] = useSearchParams();
  const single = sp.get("layout") === "single";
  const setLayout = (v: "sheet" | "single") => {
    const n = new URLSearchParams(sp);
    if (v === "single") n.set("layout", "single");
    else n.delete("layout");
    setSp(n, { replace: true });
  };
  const nav = useNavigate();
  const batchId = sp.get("b");
  const productId = sp.get("p");
  const q = useApi(["trace", "labels", batchId, productId], () => window.api.trace.labels({ batchId, productId }));
  const [copies, setCopies] = useState("1");
  const each = Math.min(500, Math.max(1, Number(copies) || 1));
  const labels = (q.data ?? []).flatMap((l) => Array.from({ length: each }, (_, i) => ({ ...l, key: `${l.id}-${i}` })));

  async function print() {
    try {
      const r = await window.api.print.page({ silent: false });
      if (r) toast(r.message);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") {
        e.preventDefault();
        void print();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <div className="no-print">
        <PageHead
          title="Labels"
          sub={q.data ? `${labels.length} label${labels.length === 1 ? "" : "s"}, for ${q.data.length} batch${q.data.length === 1 ? "" : "es"} that can be sold. Scan one on New sale to sell from that exact batch.` : undefined}
        >
          <button type="button" className="btn btn-outline" onClick={() => nav(-1)}>
            <ArrowLeft size={16} strokeWidth={1.5} aria-hidden /> Back
          </button>
          <button type="button" className="btn btn-primary" disabled={!labels.length} onClick={() => void print()} title="Ctrl+P">
            <Printer size={16} strokeWidth={1.5} aria-hidden /> Print labels
          </button>
        </PageHead>
        {q.error ? <p className="note note-bad">{q.error.message}</p> : null}
        {q.data && !labels.length ? <p className="note">No batch here is for sale, so there is nothing to label.</p> : null}
        {labels.length ? (
          <div className="mb-3 flex flex-wrap items-center gap-3">
            <div role="radiogroup" aria-label="Label layout" className="inline-flex overflow-hidden rounded-xl border border-line bg-paper">
              {(
                [
                  ["sheet", "A4 sticker sheet"],
                  ["single", "One per page (label printer)"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={(k === "single") === single}
                  onClick={() => setLayout(k)}
                  className={`inline-flex min-h-11 items-center whitespace-nowrap border-r border-line px-3.5 text-[13px] font-medium last:border-r-0 ${(k === "single") === single ? "bg-ink text-on-ink" : "text-muted hover:text-ink"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-2 text-[14px]">
              Labels for each batch
              <input className="input !w-20 text-right" inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value.replace(/\D/g, "").slice(0, 3))} />
            </label>
            <p className="note m-0">{single ? "Each label prints on its own 63.5 × 38.1 mm page. Pick the label printer in the print window." : "A4, 3 × 7 labels of 63.5 × 38.1 mm."}</p>
          </div>
        ) : null}
      </div>
      <div className={`labels ${single ? "labels-single" : ""}`} aria-label="Labels">
        {labels.map((l) => (
          <article key={l.key} className="label" aria-label={`Label ${l.code}`}>
            <b className="label-name">{l.productName}</b>
            {canEncode128(l.code) ? <Barcode value={l.code} height={44} className="label-bars" /> : <p className="m-0 text-[11px]">No barcode: this batch number has characters a barcode can&apos;t hold.</p>}
            <span className="label-code">{l.code}</span>
            <span className="label-meta">
              <span>{l.batchNo === NOT_RECORDED ? "" : `Batch ${l.batchNo}`}</span>
              <span>{l.expiryDate ? `Exp ${formatDate(l.expiryDate)}` : ""}</span>
              <b>{formatRs(l.price)}</b>
            </span>
          </article>
        ))}
      </div>
    </>
  );
}
