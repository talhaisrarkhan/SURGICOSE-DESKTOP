import { useEffect, useState } from "react";
import { karachiDay } from "@shared/dates";
import { paisaToInput } from "@shared/money";
import { warrantyStatement } from "@shared/warranty";
import { Field } from "../components/Field";
import { AppearancePanel } from "../components/Appearance";
import { BackupCard } from "../components/BackupCard";
import { shortDate } from "../components/Kit";
import { PageHead } from "../components/Layout";
import { toast } from "../components/Toaster";
import { changeText } from "../lib/changes";
import { errorField, useApi, useSave } from "../lib/query";

function BusinessCard() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const [f, setF] = useState({ businessName: "", address: "", phone: "", invoicePrefix: "", openingCash: "" });
  useEffect(() => {
    if (s.data) setF({ businessName: s.data.businessName, address: s.data.address, phone: s.data.phone, invoicePrefix: s.data.invoicePrefix, openingCash: paisaToInput(s.data.openingCash) });
  }, [s.data]);
  const save = useSave(window.api.settings.saveBusiness, (r) => toast(r.changed ? "Business details saved" : "Nothing changed"));
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <section className="card" aria-labelledby="h-biz">
      <h2 id="h-biz" className="card-head m-0">
        Business
      </h2>
      <form
        className="card-body grid gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(f);
        }}
      >
        <Field label="Business name on bills" value={f.businessName} onChange={set("businessName")} invalid={bad === "businessName"} required />
        <Field label="Address" value={f.address} onChange={set("address")} invalid={bad === "address"} />
        <Field label="Phone" value={f.phone} onChange={set("phone")} placeholder="Add shop phone" inputMode="tel" invalid={bad === "phone"} />
        <Field label="Bill number starts with" value={f.invoicePrefix} onChange={set("invoicePrefix")} invalid={bad === "invoicePrefix"} maxLength={12} autoComplete="off" hint="New bills use this. Saved bills keep their number." />
        <Field label="Cash in hand before you started SURGICOZ (Rs)" value={f.openingCash} onChange={set("openingCash")} inputMode="decimal" autoComplete="off" invalid={bad === "openingCash"} />
        <div>
          <button className="btn btn-accent" disabled={save.isPending || !s.data}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}

function WarrantyCard() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const [f, setF] = useState({ warrantyName: "", warrantyFather: "", warrantyCnic: "", warrantyNotes: "" });
  useEffect(() => {
    if (s.data) setF({ warrantyName: s.data.warrantyName, warrantyFather: s.data.warrantyFather, warrantyCnic: s.data.warrantyCnic, warrantyNotes: s.data.warrantyNotes });
  }, [s.data]);
  const save = useSave(window.api.settings.saveWarranty, (r) => toast(r.changed ? "Warranty saved" : "Nothing changed"));
  const bad = errorField(save.error);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const preview = s.data ? warrantyStatement({ name: f.warrantyName, fatherName: f.warrantyFather, cnic: f.warrantyCnic }, { name: s.data.businessName, address: s.data.address }) : "";
  return (
    <section className="card" aria-labelledby="h-warranty">
      <h2 id="h-warranty" className="card-head m-0">
        Warranty on bills
      </h2>
      <form
        className="card-body grid gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(f);
        }}
      >
        <p className="note">The drug warranty (Drugs Act 1976, section 23) printed at the foot of every bill. Copy the details from the identity card of the person who gives it. Leave the name empty to print no warranty.</p>
        <Field label="Name (as on identity card)" value={f.warrantyName} onChange={set("warrantyName")} invalid={bad === "warrantyName"} autoComplete="off" />
        <Field label="Father's name" value={f.warrantyFather} onChange={set("warrantyFather")} invalid={bad === "warrantyFather"} autoComplete="off" />
        <Field label="CNIC (identity number)" value={f.warrantyCnic} onChange={set("warrantyCnic")} placeholder="12345-1234567-1" inputMode="numeric" invalid={bad === "warrantyCnic"} autoComplete="off" />
        <label className="field">
          <span>Notes under the warranty (one per line)</span>
          <textarea className="input min-h-[140px] py-2" value={f.warrantyNotes} onChange={set("warrantyNotes")} aria-invalid={bad === "warrantyNotes" || undefined} />
        </label>
        {preview ? (
          <p className="note">
            <strong>On the bill:</strong> {preview}
          </p>
        ) : null}
        <p className="note">The business name and address come from the Business card.</p>
        <div>
          <button className="btn btn-accent" disabled={save.isPending || !s.data}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}

function TaxCard() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const [on, setOn] = useState(false);
  const [rate, setRate] = useState("18");
  useEffect(() => {
    if (s.data) {
      setOn(s.data.salesTaxEnabled);
      setRate(String(s.data.salesTaxRateBp / 100));
    }
  }, [s.data]);
  const save = useSave(window.api.settings.saveTax, (r) => toast(r.message));
  return (
    <section className="card" aria-labelledby="h-tax">
      <h2 id="h-tax" className="card-head m-0">
        Sales tax and FBR
      </h2>
      <form
        className="card-body grid gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ salesTaxEnabled: on, salesTaxRate: rate });
        }}
      >
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="switch" checked={on} onChange={(e) => setOn(e.target.checked)} />
          <span>Registered for sales tax</span>
        </label>
        <Field label="Sales tax rate (%)" value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" autoComplete="off" invalid={errorField(save.error) === "salesTaxRate"} />
        <p className="note">When on, bills show sales tax and keep a place for the FBR invoice number and QR code. The live FBR link is not part of this version.</p>
        <div>
          <button className="btn btn-accent" disabled={save.isPending || !s.data}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}

function PrinterCard() {
  const q = useApi(["print", "printers"], () => window.api.print.printers());
  const [printer, setPrinter] = useState("");
  const [onSave, setOnSave] = useState(false);
  useEffect(() => {
    if (q.data) {
      setPrinter(q.data.defaultPrinter ?? "");
      setOnSave(q.data.printOnSave);
    }
  }, [q.data]);
  const save = useSave(window.api.print.savePrinter, (r) => toast(r.message));
  const list = q.data?.printers ?? [];
  const missing = !!printer && q.data && !list.some((p) => p.name === printer);
  return (
    <section className="card" aria-labelledby="h-printer">
      <h2 id="h-printer" className="card-head m-0">
        Printer
      </h2>
      <form
        className="card-body grid gap-3.5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ defaultPrinter: printer || null, printOnSave: onSave });
        }}
      >
        <label className="field">
          <span>Default printer for bills</span>
          <select className="input" value={printer} onChange={(e) => setPrinter(e.target.value)}>
            <option value="">Ask every time (print window)</option>
            {missing ? <option value={printer}>{printer} (not found)</option> : null}
            {list.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
                {p.isDefault ? " (Windows default)" : ""}
              </option>
            ))}
          </select>
        </label>
        {q.data && !list.length ? <p className="note">No printer is installed on this computer. Bills can still be saved as PDF.</p> : null}
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" className="switch" checked={onSave} onChange={(e) => setOnSave(e.target.checked)} />
          <span>Print the bill as soon as it is saved</span>
        </label>
        <p className="note">With a default printer, bills print straight away without the print window. Ctrl+P prints the bill on screen.</p>
        <div>
          <button className="btn btn-accent" disabled={save.isPending || !q.data}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}

function ChangesCard() {
  const q = useApi(["settings", "changes"], () => window.api.settings.changes());
  return (
    <section className="card" aria-labelledby="h-changes">
      <h2 id="h-changes" className="card-head m-0">
        Recent changes
      </h2>
      <div className="max-h-[420px] overflow-auto">
        {q.data?.map((c) => (
          <div key={c.id} className="todo">
            <div>{changeText(c)}</div>
            <span className="sub whitespace-nowrap">
              {shortDate(karachiDay(new Date(c.at)))} {new Date(c.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Karachi" })}
            </span>
          </div>
        ))}
        {q.data && !q.data.length ? <p className="note p-5">No changes yet.</p> : null}
      </div>
    </section>
  );
}

const KEYS: [string, string][] = [
  ["F2", "New sale, ready to scan"],
  ["Enter", "Add the scanned item"],
  ["Ctrl + S", "Save the bill"],
  ["Ctrl + P", "Print the page"],
  ["Esc", "Close a box"],
];

export function Settings() {
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid grid-cols-2 items-start gap-[18px]">
        <div className="grid gap-[18px]">
          <BusinessCard />
          <TaxCard />
          <BackupCard />
          <PrinterCard />
        </div>
        <div className="grid gap-[18px]">
          <WarrantyCard />
          <section className="card" aria-labelledby="h-look">
            <h2 id="h-look" className="card-head m-0">
              Appearance
            </h2>
            <div className="card-body">
              <AppearancePanel />
            </div>
          </section>
          <ChangesCard />
          <section className="card" aria-labelledby="h-keys">
            <h2 id="h-keys" className="card-head m-0">
              Shortcuts
            </h2>
            <dl className="card-body kv">
              {KEYS.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>
    </>
  );
}
