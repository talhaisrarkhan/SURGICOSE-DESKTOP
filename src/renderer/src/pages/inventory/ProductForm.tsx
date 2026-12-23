import { useState } from "react";
import type { ProductDetail } from "@shared/api";
import { paisaToInput } from "@shared/money";
import { NOT_RECORDED, OTHER_UNIT, unitOptions } from "@shared/stock";
import { openDialog } from "../../components/Dialogs";
import { Field } from "../../components/Field";
import { FormModal, Two, useForm } from "../../components/FormModal";
import { Modal } from "../../components/Modal";
import { deleteProduct } from "../../components/StockForms";
import { useApi } from "../../lib/query";

type Options = { /** Name to start with. */ name?: string; onSaved?: (id: string) => void; onDeleted?: () => void };
/** Add (no id) or edit a product, from any screen. */
export const productForm = (id: string | null, o: Options = {}) => openDialog((close) => <ProductFormModal id={id} o={o} onClose={close} />);

function ProductFormModal({ id, o, onClose }: { id: string | null; o: Options; onClose: () => void }) {
  const cats = useApi(["inventory", "categories"], () => window.api.inventory.categories());
  const units = useApi(["inventory", "units"], () => window.api.inventory.units());
  const detail = useApi(["inventory", "detail", id], () => (id ? window.api.inventory.detail(id) : Promise.resolve(null)));
  const ready = cats.data && units.data && (id === null || detail.data !== undefined);
  if (!ready || (id && !detail.data)) {
    return (
      <Modal title={id ? "Edit product" : "Add product"} onClose={onClose}>
        <p className="note">{ready ? "This product no longer exists." : "Loading…"}</p>
      </Modal>
    );
  }
  return <Form product={detail.data ?? null} o={o} categories={cats.data!} units={units.data!} onClose={onClose} />;
}

type FormState = Record<"name" | "sku" | "categoryId" | "unit" | "unitOther" | "cost" | "hospital" | "pharmacy" | "minStock" | "qty" | "batchNo" | "expiryDate", string>;

function Form({ product: p, o, categories, units, onClose }: { product: ProductDetail | null; o: Options; categories: { id: string; name: string }[]; units: string[]; onClose: () => void }) {
  // Batches the form's batch no. and expiry would apply to: sellable stock.
  const live = (p?.batches ?? []).filter((b) => b.status === "ok");
  const expiries = [...new Set(live.map((b) => b.expiryDate))];
  const nos = [...new Set(live.map((b) => b.batchNo))];
  const mixedExpiry = expiries.filter(Boolean).length > 1;
  const mixedBatch = nos.length > 1;
  // A product with no stock at all (e.g. from the starting product list) can be given its stock in hand here.
  const noStock = !!p && (p.batches ?? []).every((b) => b.status === "written_off" || b.qtyOnHand === 0);

  const [f, setF] = useState<FormState>({
    name: p?.name ?? o.name ?? "",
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

  const form = useForm(
    () => {
      const { qty, ...rest } = f;
      return p ? window.api.inventory.update({ id: p.id, ...rest, qty: noStock ? qty : "" }) : window.api.inventory.create({ ...rest, qty });
    },
    (r) => {
      onClose();
      o.onSaved?.(r.id);
    },
  );
  const inv = form.bad;

  return (
    <FormModal
      title={p ? "Edit product" : "Add product"}
      onClose={onClose}
      form={form}
      saveLabel="Save product"
      onDelete={p ? { label: "Delete", run: () => deleteProduct({ id: p.id, name: p.name, units: p.batches.reduce((n, b) => n + b.qtyOnHand, 0) }, o.onDeleted) } : undefined}
    >
        {p?.priceIsEstimate ? <p className="note text-warn">The sale prices are estimates (cost + 15%). Type the real ones, or leave them empty to keep them as they are.</p> : null}
        <Two>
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
          <Field label="Hospital price (Rs)" value={f.hospital} onChange={set("hospital")} placeholder={p ? `Empty = keep ${paisaToInput(p.hospitalPrice)}` : "Empty = cost + 15%"} inputMode="decimal" autoComplete="off" invalid={inv("hospital")} />
          <Field label="Pharmacy price (Rs)" value={f.pharmacy} onChange={set("pharmacy")} placeholder={p ? `Empty = keep ${paisaToInput(p.pharmacyPrice)}` : "Empty = cost + 15%"} inputMode="decimal" autoComplete="off" invalid={inv("pharmacy")} />
          <Field label="Minimum stock" value={f.minStock} onChange={set("minStock")} inputMode="numeric" autoComplete="off" invalid={inv("minStock")} />
          {p && !noStock ? null : <Field label="Stock in hand now" value={f.qty} onChange={set("qty")} placeholder="0" inputMode="numeric" autoComplete="off" invalid={inv("qty")} />}
          <Field label="Batch no." value={f.batchNo} onChange={set("batchNo")} placeholder={mixedBatch ? "Several batches: empty keeps them" : "e.g. L4521A"} autoComplete="off" invalid={inv("batchNo")} className="[&_input]:font-mono" />
          <Field label="Expiry date" type="date" value={f.expiryDate} onChange={set("expiryDate")} invalid={inv("expiryDate")} />
        </Two>
        <p className="note">
          {p && noStock
            ? "This product has no stock yet. Enter the stock in hand now, with its batch no. and expiry date (empty if it does not expire). Later stock comes in from Purchases."
            : p
            ? `${mixedBatch || mixedExpiry ? "This product has stock from more than one batch. " : ""}A batch no. or expiry date typed here is set on all of its stock that is for sale. Leave a field empty to keep the batches as they are.`
            : "Leave the expiry date empty if this product does not expire. More stock comes in from Purchases."}
        </p>
    </FormModal>
  );
}
