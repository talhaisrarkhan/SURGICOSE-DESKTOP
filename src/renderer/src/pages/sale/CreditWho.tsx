import { useState } from "react";
import type { CustomerOption } from "@shared/api";
import { formatRs } from "@shared/money";
import { Field } from "../../components/Field";
import { FormModal, Two, useForm } from "../../components/FormModal";
import { SelectField } from "../../components/Kit";

/** Credit needs a name: a walk-in customer is asked who they are, or picked from the list. */
export function CreditWho({ customers, onPick, onClose }: { customers: CustomerOption[]; onPick: (id: string) => void; onClose: () => void }) {
  const [who, setWho] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const list = [...customers].sort((a, b) => a.name.localeCompare(b.name));
  const form = useForm(
    async () => {
      if (who) return { id: who, message: `Credit for ${list.find((c) => c.id === who)?.name}` };
      if (list.some((c) => c.name.toLowerCase() === name.trim().toLowerCase())) throw new Error("Already saved. Choose them from the list above.");
      return window.api.customers.add({ name, type: "person", location: "", phone, whatsapp: phone, email: "" });
    },
    (r) => {
      onClose();
      onPick(r.id);
    },
  );
  return (
    <FormModal title="Who is taking credit?" sub="So you know who to collect from." onClose={onClose} form={form} saveLabel="Use credit">
      <SelectField label="Customer" value={who} onChange={setWho} items={[["", "New person"], ...list.map((c): [string, string] => [c.id, c.name + (c.balance > 0 ? `, owes ${formatRs(c.balance)}` : "")])]} />
      {who ? null : (
        <Two>
          <Field label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} invalid={form.bad("name")} data-autofocus />
          <Field label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="03xx-xxxxxxx" maxLength={40} />
        </Two>
      )}
    </FormModal>
  );
}
