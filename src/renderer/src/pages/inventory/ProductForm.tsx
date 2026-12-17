import { useState } from "react";
import type { ProductDetail } from "@shared/api";
import { paisaToInput } from "@shared/money";
import { NOT_RECORDED, OTHER_UNIT, unitOptions } from "@shared/stock";
import { Field } from "../../components/Field";
import { Modal } from "../../components/Modal";
import { toast } from "../../components/Toaster";
import { errorField, useApi, useSave } from "../../lib/query";

/** Add or edit a product (brief §6.5 product form). Loads what it needs, then shows the form. */
export function ProductFormModal({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved: (id: string) => void }) {
  const cats = useApi(["inventory", "categories"], () => window.api.inventory.categories());
  const units = useApi(["inventory", "units"], () => window.api.inventory.units());
  const detail = useApi(["inventory", "detail", id], () => (id ? window.api.inventory.detail(id) : Promise.resolve(null)));
  const ready = cats.data && units.data && (id === null || detail.data !== undefined);
  if (!ready) {
    return (
      <Modal title={id ? "Edit product" : "Add product"} onClose={onClose}>
        <p className="note">Loading…</p>
      </Modal>
    );
  }
  if (id && !detail.data) {
    return (
      <Modal title="Edit product" onClose={onClose}>
        <p className="note">This product no longer exists.</p>
      </Modal>
    );
  }
  return <Form product={detail.data ?? null} categories={cats.data!} units={units.data!} onClose={onClose} onSaved={onSaved} />;
}

type FormState = Record<"name" | "sku" | "categoryId" | "unit" | "unitOther" | "cost" | "hospital" | "pharmacy" | "minStock" | "qty" | "batchNo" | "expiryDate", string>;

function Form({ product: p, categories, units, onClose, onSaved }: { product: ProductDetail | null; categories: { id: string; name: string }[]; units: string[]; onClose: () => void; onSaved: (id: string) => void }) {
  // Batches the form's batch no. and expiry would apply to: sellable stock.
  const live = (p?.batches ?? []).filter((b) => b.status === "ok");
  const expiries = [...new Set(live.map((b) => b.expiryDate))];
  const nos = [...new Set(live.map((b) => b.batchNo))];
  const mixedExpiry = expiries.filter(Boolean).length > 1;
  const mixedBatch = nos.length > 1;
  // A product with no stock at all (e.g. from the starting product list) can be given its stock in hand here.
  const noStock = !!p && (p.batches ?? []).every((b) => b.status === "written_off" || b.qtyOnHand === 0);

  const [f, setF] = useState<FormState>({
    name: p?.name ?? "",
    sku: p?.sku ?? "",
    categoryId: p?.categoryId ?? categories[0]?.id ?? "",
    unit: p?.unit ?? "pc",
    unitOther: "",
    cost: p ? paisaToInput(p.costPrice) : "",
    hospital: p && !p.priceIsEstimate ? paisaToInput(p.hospitalPrice) : "",
    pharmacy: p && !p.priceIsEstimate ? paisaToInput(p.pharmacyPrice) : "",
    minStock: p ? String(p.minStock) : "10",
    qty: "",
    batchNo: nos.length === 1 && nos[0] !== NOT_RECORDED ? nos[0]! : "",
    expiryDate: !mixedExpiry && expiries.length === 1 ? (expiries[0] ?? "") : "",
  });
  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const save = useSave(
    () => {
      const { qty, ...rest } = f;
      return p ? window.api.inventory.update({ id: p.id, ...rest, qty: noStock ? qty : "" }) : window.api.inventory.create({ ...rest, qty });
    },
    (r) => {
      toast(r.message);
      onSaved(r.id);
    },
  );
  const bad = errorField(save.error);
  const inv = (k: string) => bad === k;

  return (
    <Modal
      title={p ? "Edit product" : "Add product"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="product-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save product"}
          </button>
        </>
      }
    >
      <form
        id="product-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {p?.priceIsEstimate ? <p className="note text-warn">The sale prices are estimates (cost + 15%). Type the real ones, or leave them empty to keep cost + 15%.</p> : null}
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Name" value={f.name} onChange={set("name")} invalid={inv("name")} required />
          <Field label="Code or barcode" value={f.sku} onChange={set("sku")} invalid={inv("sku")} required className="[&_input]:font-mono" />
          <label className="field">
            <span>Category</span>
            <select className="input" value={f.categoryId} onChange={set("categoryId")} aria-invalid={inv("categoryId") || undefined}>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Unit</span>
            <select className="input" value={f.unit} onChange={set("unit")}>
              {unitOptions(units, p?.unit).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {f.unit === OTHER_UNIT ? <Field label="Type the unit" value={f.unitOther} onChange={set("unitOther")} placeholder="e.g. box of 50" invalid={inv("unitOther")} autoFocus /> : null}
          <Field label="Cost (Rs)" value={f.cost} onChange={set("cost")} inputMode="decimal" autoComplete="off" invalid={inv("cost")} required />
          <Field label="Hospital price (Rs)" value={f.hospital} onChange={set("hospital")} placeholder="Empty = cost + 15%" inputMode="decimal" autoComplete="off" invalid={inv("hospital")} />
          <Field label="Pharmacy price (Rs)" value={f.pharmacy} onChange={set("pharmacy")} placeholder="Empty = cost + 15%" inputMode="decimal" autoComplete="off" invalid={inv("pharmacy")} />
          <Field label="Minimum stock" value={f.minStock} onChange={set("minStock")} inputMode="numeric" autoComplete="off" invalid={inv("minStock")} />
          {p && !noStock ? null : <Field label="Stock in hand now" value={f.qty} onChange={set("qty")} placeholder="0" inputMode="numeric" autoComplete="off" invalid={inv("qty")} />}
          <Field label="Batch no." value={f.batchNo} onChange={set("batchNo")} placeholder={mixedBatch ? "Several batches: empty keeps them" : "e.g. L4521A"} autoComplete="off" invalid={inv("batchNo")} className="[&_input]:font-mono" />
          <Field label="Expiry date" type="date" value={f.expiryDate} onChange={set("expiryDate")} invalid={inv("expiryDate")} />
        </div>
        <p className="note">
          {p && noStock
            ? "This product has no stock yet. Enter the stock in hand now, with its batch no. and expiry date (empty if it does not expire). Later stock comes in by receiving a purchase order."
            : p
            ? `${mixedBatch || mixedExpiry ? "This product has stock from more than one batch. " : ""}A batch no. or expiry date typed here is set on all of its stock that is for sale. Leave a field empty to keep the batches as they are.`
            : "Leave the expiry date empty if this product does not expire. More stock is added when you receive a purchase order."}
        </p>
        {save.error ? <p className="note note-bad">{save.error.message}</p> : null}
      </form>
    </Modal>
  );
}
