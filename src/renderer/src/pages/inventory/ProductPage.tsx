import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import type { LedgerRow, ProductDetail } from "@shared/api";
import { today } from "@shared/dates";
import { formatRs, type Paisa } from "@shared/money";
import { NOT_RECORDED } from "@shared/stock";
import { ask } from "../../components/Dialogs";
import { Acts, DeleteAct, EditAct, Gone, shortDate, SubHead, usePager } from "../../components/Kit";
import { addStockForm, deleteProduct, deleteStockChange, editStockChange } from "../../components/StockForms";
import { Chip, ClickRow, ExpiryChip, ProductImage, Table } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";
import { BatchActs } from "./Inventory";
import { productForm } from "./ProductForm";

/** One product: prices, the batches on the shelf, and every item that came in or went out. */
export function ProductPage() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const q = useApi(["inventory", "detail", id], () => window.api.inventory.detail(id));
  const ledger = useApi(["inventory", "ledger", id], () => window.api.inventory.ledger(id));
  const p = q.data;
  if (p === null) return <Gone what="This product was deleted" back="/inventory" />;
  if (!p) return <p className="note">{q.error?.message ?? "Loading…"}</p>;
  const addStock = () => addStockForm({ id: p.id, name: p.name, cost: p.costPrice, inStock: p.inStock });
  const gone = () => nav("/inventory");
  const margin = (price: Paisa) => (price ? `${Math.round(((price - p.costPrice) / price) * 100)}% profit` : "");
  const batches = p.batches.filter((b) => b.qtyOnHand > 0);
  return (
    <>
      <SubHead back="/inventory" backLabel="Inventory" title={p.name} sub={`${p.sku}, ${p.categoryName}`}>
        <button type="button" className="btn btn-outline" onClick={addStock}>
          <Plus size={18} strokeWidth={1.75} aria-hidden /> Add stock
        </button>
        <button type="button" className="btn btn-accent" onClick={() => productForm(id, { onDeleted: gone })}>
          <Pencil size={18} strokeWidth={1.75} aria-hidden /> Edit product
        </button>
        <button type="button" className="btn btn-outline btn-del" onClick={() => deleteProduct({ id, name: p.name, units: p.inStock }, gone)}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Delete
        </button>
      </SubHead>
      <div className="det">
        <div className="grid gap-[18px]">
          <section className="kpis" aria-label="Stock and prices">
            <Fact label="In stock" value={`${p.inStock} ${p.unit}`} note={`Minimum ${p.minStock}`} tone={p.inStock <= 0 ? "text-bad" : p.low ? "text-warn" : ""} />
            <Fact label="Cost" value={formatRs(p.costPrice)} />
            <Fact label="Hospital price" value={formatRs(p.hospitalPrice)} note={margin(p.hospitalPrice)} />
            <Fact label="Pharmacy price" value={formatRs(p.pharmacyPrice)} note={margin(p.pharmacyPrice)} />
          </section>
          {p.priceIsEstimate ? (
            <div className="strip strip-warn">
              <span>These prices are an estimate (cost + 15%). Set the real ones.</span>
              <button type="button" className="btn btn-outline" onClick={() => productForm(id, { onDeleted: gone })}>
                Set prices
              </button>
            </div>
          ) : null}
          <section className="card" aria-labelledby="h-shelf">
            <h2 id="h-shelf" className="card-head m-0">
              Batches on the shelf
            </h2>
            <Table
              head={["Batch", "Expiry", ">Left", ""]}
              empty="No stock"
              emptyMore={
                <button type="button" className="btn btn-accent mt-2" onClick={addStock}>
                  <Plus size={18} strokeWidth={1.75} aria-hidden /> Add stock
                </button>
              }
            >
              {batches.map((b) => (
                <ClickRow key={b.id} onOpen={() => nav(`/trace?b=${b.id}`)} label={`Batch ${b.batchNo}`}>
                  <td>
                    {b.batchNo === NOT_RECORDED ? <span className="text-muted">{NOT_RECORDED}</span> : <b>{b.batchNo}</b>} {b.status === "stopped" ? <Chip kind="bad">Sale stopped</Chip> : null}
                    <span className="sub">{b.supplierName ?? "Opening stock"}</span>
                  </td>
                  <td>
                    <ExpiryChip expiry={b.expiryDate} today={today()} />
                  </td>
                  <td className="r">
                    <b>{b.qtyOnHand}</b>
                  </td>
                  <td className="r">
                    <BatchActs b={{ ...b, productName: p.name }} />
                  </td>
                </ClickRow>
              ))}
            </Table>
          </section>
          <section className="card" aria-labelledby="h-ledger">
            <h2 id="h-ledger" className="card-head m-0">
              Every item in and out
            </h2>
            {ledger.data ? <Ledger rows={ledger.data.rows} product={p.name} /> : <p className="note p-5">{ledger.error?.message ?? "Loading…"}</p>}
          </section>
        </div>
        <Photo p={p} />
      </div>
    </>
  );
}

const Fact = ({ label, value, note, tone = "" }: { label: string; value: string; note?: string; tone?: string }) => (
  <div className="kpi">
    <span className="kpi-name">{label}</span>
    <b className={`num ${tone}`}>{value}</b>
    {note ? <small>{note}</small> : null}
  </div>
);

function what(r: LedgerRow): string {
  switch (r.kind) {
    case "purchase":
      return `Bought from ${r.party}`;
    case "sale":
      return `Sold to ${r.party}`;
    case "return":
      return `Returned by ${r.party}`;
    case "supplier_return":
      return `Sent back to ${r.party}`;
    case "opening":
      return "Stock added";
    case "write_off":
      return r.to ? `Damaged, returned by ${r.party}` : `Taken off the shelf${r.ref ? `: ${r.ref}` : ""}`;
    case "adjustment":
      return r.ref || "Stock corrected";
  }
}

function Ledger({ rows, product }: { rows: LedgerRow[]; product: string }) {
  const nav = useNavigate();
  const [shown, pager] = usePager([...rows].reverse());
  return (
    <>
      <Table head={["What happened", "Date", ">In or out", ">Stock after", ""]} empty="Nothing yet">
        {shown.map((r) => {
          const n = r.qtyIn - r.qtyOut;
          return (
            <ClickRow key={r.id} onOpen={() => (r.to ? void nav(r.to) : r.hand ? editStockChange(r, product) : undefined)} label={what(r)}>
              <td>
                <b className="font-semibold">{what(r)}</b>
                <span className="sub">{[r.to ? r.ref : "", r.batchNo === NOT_RECORDED ? "" : `batch ${r.batchNo}`].filter(Boolean).join(", ")}</span>
              </td>
              <td className="whitespace-nowrap">{shortDate(r.day)}</td>
              <td className="r">
                <b className={n > 0 ? "text-ok" : ""}>
                  {n > 0 ? "+" : n < 0 ? "−" : ""}
                  {Math.abs(n)}
                </b>
              </td>
              <td className="r">{r.balance}</td>
              <td className="r">
                {r.hand ? (
                  <Acts>
                    <EditAct what="change" onClick={() => editStockChange(r, product)} />
                    <DeleteAct what="change" onClick={() => deleteStockChange(r.id)} />
                  </Acts>
                ) : null}
              </td>
            </ClickRow>
          );
        })}
      </Table>
      {pager}
    </>
  );
}

function Photo({ p }: { p: ProductDetail }) {
  const [busy, setBusy] = useState(false);
  async function upload() {
    setBusy(true);
    try {
      const r = await window.api.inventory.uploadPhoto(p.id);
      if (r) toast(r.message);
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  const img = p.image && p.image.sourceUrl !== "upload" ? p.image : null;
  return (
    <aside className="card side p-5">
      <ProductImage id={p.id} version={p.imageVersion} hasPhoto={p.hasPhoto} name={p.name} size="large" className="aspect-[4/3] w-full border border-line" />
      <button type="button" className="btn btn-outline" disabled={busy} onClick={() => void upload()}>
        <Upload size={18} strokeWidth={1.75} aria-hidden /> {busy ? "Saving photo…" : p.hasPhoto ? "Change photo" : "Add photo"}
      </button>
      {p.hasPhoto ? (
        <button type="button" className="btn btn-outline btn-del" onClick={() => ask({ title: "Remove this photo?", yes: "Remove", run: () => window.api.inventory.removePhoto(p.id) })}>
          <Trash2 size={18} strokeWidth={1.75} aria-hidden /> Remove photo
        </button>
      ) : null}
      {img ? (
        <p className="note text-[12px]">
          Example photo of this type of product, not this exact brand.{" "}
          {img.sourceUrl.startsWith("https://") ? (
            <button type="button" className="inline text-left underline" onClick={() => void window.api.app.openExternal(img.sourceUrl)}>
              {img.attribution || "Source"}
            </button>
          ) : (
            img.attribution
          )}
          {img.license ? `, ${img.license}` : ""}.
        </p>
      ) : null}
    </aside>
  );
}
