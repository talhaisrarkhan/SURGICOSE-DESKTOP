import { useState } from "react";
import type { CustomerRow } from "@shared/api";
import { paisaToInput } from "@shared/money";
import { errorField, useSave } from "../lib/query";
import { Field } from "./Field";
import { Modal } from "./Modal";
import { toast } from "./Toaster";

/** Add or edit a customer (brief §6.7). `onSaved` gets the customer's id. */
export function CustomerFormModal({ customer: c, onClose, onSaved }: { customer: CustomerRow | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [f, setF] = useState({
    name: c?.name ?? "",
    type: (c?.type === "hospital" ? "hospital" : "pharmacy") as "hospital" | "pharmacy",
    location: c?.location ?? "",
    phone: c?.phone ?? "",
    whatsapp: c?.whatsapp ?? "",
    email: c?.email ?? "",
    openingBalance: c ? paisaToInput(c.openingBalance) : "0",
  });
  const save = useSave(
    () => (c ? window.api.customers.edit({ id: c.id, ...f }) : window.api.customers.add(f)),
    (r) => {
      toast(r.message);
      onSaved(r.id);
    },
  );
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      title={c ? `Edit ${c.name}` : "Add customer"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="customer-form" className="btn btn-accent" disabled={save.isPending}>
            {save.isPending ? "Saving…" : "Save customer"}
          </button>
        </>
      }
    >
      <form
        id="customer-form"
        className="grid gap-3.5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="Name" value={f.name} onChange={set("name")} invalid={bad === "name"} required maxLength={120} />
          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-1.5 text-[13px] text-muted">Type</legend>
            <div className="flex gap-2">
              {(["hospital", "pharmacy"] as const).map((t) => (
                <label key={t} className="flex min-h-12 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line px-3.5 has-[:checked]:border-accent has-[:checked]:bg-accent-soft">
                  <input type="radio" name="ctype" checked={f.type === t} onChange={() => setF({ ...f, type: t })} />
                  {t === "hospital" ? "Hospital" : "Pharmacy"}
                </label>
              ))}
            </div>
          </fieldset>
          <Field label="Location" value={f.location} onChange={set("location")} placeholder="e.g. Mandian, Abbottabad" maxLength={120} />
          <Field label="Phone" value={f.phone} onChange={set("phone")} inputMode="tel" maxLength={40} />
          <Field label="WhatsApp" value={f.whatsapp} onChange={set("whatsapp")} inputMode="tel" placeholder="e.g. 0300-1234567" maxLength={40} />
          <Field label="Email" value={f.email} onChange={set("email")} inputMode="email" invalid={bad === "email"} maxLength={120} />
          <Field label="Owed before you started SURGICOZ (Rs)" value={f.openingBalance} onChange={set("openingBalance")} inputMode="decimal" invalid={bad === "openingBalance"} />
        </div>
        <p className="note">Hospitals are billed at the hospital price, pharmacies at the pharmacy price. Use a minus opening balance if you owe them.</p>
        {save.error ? <p className="note note-bad">{save.error.message}</p> : null}
      </form>
    </Modal>
  );
}
