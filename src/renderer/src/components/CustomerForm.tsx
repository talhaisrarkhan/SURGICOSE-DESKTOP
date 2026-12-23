import { useState } from "react";
import { paisaToInput } from "@shared/money";
import { useApi } from "../lib/query";
import { deleteCustomer } from "../lib/people";
import { openDialog } from "./Dialogs";
import { Field } from "./Field";
import { FormModal, Two, useForm } from "./FormModal";
import { SelectField } from "./Kit";
import { Modal } from "./Modal";

/** Add (no id) or edit a customer. `onSaved` gets the customer's id. */
export const customerForm = (id: string | null, onSaved?: (id: string) => void) => openDialog((close) => <CustomerFormModal id={id} onClose={close} onSaved={onSaved} />);

function CustomerFormModal({ id, onClose, onSaved }: { id: string | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const list = useApi(["customers", "list"], () => window.api.customers.list());
  if (id && !list.data)
    return (
      <Modal title="Edit customer" onClose={onClose}>
        <p className="note">Loading…</p>
      </Modal>
    );
  return <Form id={id} onClose={onClose} onSaved={onSaved} c={id ? list.data?.find((x) => x.id === id) : undefined} />;
}

type C = Awaited<ReturnType<typeof window.api.customers.list>>[number];
type Type = "hospital" | "pharmacy" | "person";

function Form({ id, c, onClose, onSaved }: { id: string | null; c?: C; onClose: () => void; onSaved?: (id: string) => void }) {
  const [f, setF] = useState({
    name: c?.name ?? "",
    type: (c && c.type !== "walkin" ? c.type : "hospital") as Type,
    location: c?.location ?? "",
    phone: c?.phone ?? "",
    whatsapp: c?.whatsapp ?? "",
    email: c?.email ?? "",
    openingBalance: c?.openingBalance ? paisaToInput(c.openingBalance) : "",
  });
  const form = useForm(
    () => (id ? window.api.customers.edit({ id, ...f }) : window.api.customers.add(f)),
    (r) => {
      onClose();
      onSaved?.(r.id);
    },
  );
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <FormModal title={c ? "Edit customer" : "Add customer"} onClose={onClose} form={form} saveLabel="Save customer" onDelete={c ? { label: "Delete", run: () => deleteCustomer(c) } : undefined}>
      <Field label="Name" value={f.name} onChange={set("name")} invalid={form.bad("name")} required maxLength={120} data-autofocus />
      <Two>
        <SelectField
          label="Type"
          value={f.type}
          onChange={(v) => setF({ ...f, type: v as Type })}
          items={[
            ["hospital", "Hospital"],
            ["pharmacy", "Pharmacy"],
            ["person", "Person"],
          ]}
          hint={f.type === "hospital" ? "Pays the hospital price" : "Pays the pharmacy price"}
        />
        <Field label="Place" value={f.location} onChange={set("location")} placeholder="Example: Mandian, Abbottabad" maxLength={120} />
        <Field label="Phone" value={f.phone} onChange={set("phone")} inputMode="tel" placeholder="03xx-xxxxxxx" maxLength={40} />
        <Field label="WhatsApp" value={f.whatsapp} onChange={set("whatsapp")} inputMode="tel" placeholder="03xx-xxxxxxx" maxLength={40} />
        <Field label="Email" value={f.email} onChange={set("email")} inputMode="email" invalid={form.bad("email")} maxLength={120} />
        <Field label="Old balance they owe (Rs)" value={f.openingBalance} onChange={set("openingBalance")} inputMode="decimal" autoComplete="off" invalid={form.bad("openingBalance")} hint="From before SURGICOZ. Leave empty if none." />
      </Two>
    </FormModal>
  );
}
