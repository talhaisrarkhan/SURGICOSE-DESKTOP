import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Camera } from "lucide-react";
import type { ProductDetail } from "@shared/api";
import { isExpired } from "@shared/dates";
import { formatRs } from "@shared/money";
import { lifeLeftPct } from "@shared/stock";
import { Modal } from "../../components/Modal";
import { ActionButton, Chip, ExpiryChip, ProductImage } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

/** Product detail (brief §6.5): photo, prices and every batch, with links onward. */
export function ProductDetailModal({ id, onClose, onEdit }: { id: string; onClose: () => void; onEdit: (id: string) => void }) {
  const q = useApi(["inventory", "detail", id], () => window.api.inventory.detail(id));
  const info = useApi(["inventory", "list"], () => window.api.inventory.list());
  const nav = useNavigate();
  const p = q.data;
  if (!p || !info.data) {
    return (
      <Modal title="Product" onClose={onClose}>
        <p className="note">{q.error ? q.error.message : q.data === null ? "This product no longer exists." : "Loading…"}</p>
      </Modal>
    );
  }
  const now = info.data.today;
  return (
    <Modal
      title={p.name}
      onClose={onClose}
      wide
      footer={
        <>
          {p.batches.length === 0 ? (
            <span className="mr-auto">
              <ActionButton run={() => window.api.inventory.remove(p.id)} label="Delete product" confirm="Press again to delete" className="btn btn-outline text-bad" onDone={onClose} />
            </span>
          ) : null}
          <Link className="btn btn-outline" to={`/inventory/ledger/${p.id}`}>
            Stock ledger
          </Link>
          <Link className="btn btn-outline" to={`/trace/labels?p=${p.id}`}>
            Labels
          </Link>
          <Link className="btn btn-outline" to={`/purchases?order=${p.id}`}>
            Order more
          </Link>
          <button type="button" className="btn btn-primary" onClick={() => onEdit(p.id)}>
            Edit
          </button>
        </>
      }
    >
      <div className="flex items-start gap-5">
        <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} size="large" className="aspect-square w-44 flex-none border border-line" />
        <div className="grid gap-2.5">
          <PhotoControls product={p} />
          {p.image && p.image.sourceUrl !== "upload" ? (
            <p className="m-0 max-w-[520px] text-[12px] leading-snug text-muted">
              Example photo of this type of product, not this exact brand.{" "}
              {p.image.sourceUrl.startsWith("https://") ? (
                <button type="button" className="underline" onClick={() => void window.api.app.openExternal(p.image!.sourceUrl)}>
                  {p.image.attribution || "Source"}
                </button>
              ) : (
                p.image.attribution
              )}
              {p.image.license ? `, ${p.image.license}` : ""}. Upload your own photo to replace it.
            </p>
          ) : null}
          <p className="note">
            <span className="font-mono">{p.sku}</span>, {p.categoryName}, sold per {p.unit}.
          </p>
          <dl className="m-0 grid grid-cols-[auto_auto] gap-x-6 gap-y-1 text-sm">
            <dt className="text-muted">Hospital price</dt>
            <dd className="m-0">{formatRs(p.hospitalPrice)}</dd>
            <dt className="text-muted">Pharmacy price</dt>
            <dd className="m-0">{formatRs(p.pharmacyPrice)}</dd>
            <dt className="text-muted">Bought at</dt>
            <dd className="m-0">{formatRs(p.costPrice)}</dd>
            <dt className="text-muted">For sale now</dt>
            <dd className={`m-0 ${p.low ? "text-bad" : ""}`}>
              {p.inStock} <span className="text-muted">(minimum {p.minStock})</span>
            </dd>
          </dl>
          {p.priceIsEstimate ? <p className="note text-warn">The sale prices are an estimate (cost + 15%). Press Edit to set the real ones.</p> : null}
        </div>
      </div>
      <div className="table-scroll -mx-6 border-t border-line">
        <table className="tbl">
          <thead>
            <tr>
              <th>Batch</th>
              <th>Wholesaler</th>
              <th>Expiry</th>
              <th className="r">Life left</th>
              <th className="r">Qty</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {p.batches.length ? (
              p.batches.map((b) => {
                const life = lifeLeftPct(b, now);
                return (
                  <tr key={b.id}>
                    <td className="font-mono text-[13px] whitespace-nowrap">
                      <button type="button" className="underline decoration-line-strong underline-offset-4 hover:decoration-ink" onClick={() => nav(`/trace?b=${b.id}`)}>
                        {b.batchNo}
                      </button>
                    </td>
                    <td className="text-muted">{b.supplierName ?? "Opening stock"}</td>
                    <td>
                      <ExpiryChip expiry={b.expiryDate} today={now} hasExpiry={p.hasExpiry} />
                    </td>
                    <td className="r">{life === null ? "-" : `${life}%`}</td>
                    <td className="r">{b.qtyOnHand}</td>
                    <td>
                      {b.status === "stopped" ? <Chip kind="bad">Sale stopped</Chip> : isExpired(b.expiryDate, now) ? <Chip kind="bad">Expired, blocked</Chip> : <Chip kind="ok">For sale</Chip>}
                    </td>
                    <td className="r">
                      {b.status === "stopped" ? (
                        <ActionButton run={() => window.api.inventory.releaseSale(b.id)} label="Release" confirm="Confirm release" />
                      ) : isExpired(b.expiryDate, now) ? (
                        <ActionButton run={() => window.api.inventory.writeOff(b.id)} label="Write off" confirm={`Write off ${b.qtyOnHand}?`} />
                      ) : (
                        <ActionButton run={() => window.api.inventory.stopSale(b.id)} label="Stop sale" confirm="Confirm stop" />
                      )}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="!py-[22px] text-sm text-muted">
                  No stock. Receive a purchase order to add some.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}

function PhotoControls({ product: p }: { product: ProductDetail }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap gap-2">
      <button
        type="button"
        className="btn btn-outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await window.api.inventory.uploadPhoto(p.id);
            if (r) toast(r.message);
          } catch (e) {
            toast((e as Error).message, true);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Camera size={16} strokeWidth={1.5} aria-hidden /> {busy ? "Saving photo…" : "Upload photo"}
      </button>
      {p.hasPhoto ? <ActionButton run={() => window.api.inventory.removePhoto(p.id)} label="Remove photo" confirm="Press again to remove" /> : null}
    </div>
  );
}
