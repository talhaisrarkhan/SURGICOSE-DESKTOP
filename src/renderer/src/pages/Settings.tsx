import { useEffect, useState } from "react";
import { paisaToInput } from "@shared/money";
import { Field } from "../components/Field";
import { AppearancePanel } from "../components/Appearance";
import { BackupCard } from "../components/BackupCard";
import { PageHead } from "../components/Layout";
import { toast } from "../components/Toaster";
import { errorField, useApi, useSave } from "../lib/query";

function BusinessCard() {
  const s = useApi(["settings"], () => window.api.settings.get());
  const [f, setF] = useState({ businessName: "", address: "", phone: "", openingCash: "" });
  useEffect(() => {
    if (s.data) setF({ businessName: s.data.businessName, address: s.data.address, phone: s.data.phone, openingCash: paisaToInput(s.data.openingCash) });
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
        <Field label="Cash in hand before 8 Dec 2026 (Rs)" value={f.openingCash} onChange={set("openingCash")} inputMode="decimal" autoComplete="off" invalid={bad === "openingCash"} />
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

function AboutCard() {
  const i = useApi(["app", "info"], () => window.api.app.info());
  return (
    <section className="card" aria-labelledby="h-about">
      <h2 id="h-about" className="card-head m-0">
        About
      </h2>
      <dl className="card-body m-0 grid grid-cols-[160px_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted">Version</dt>
        <dd className="m-0">{i.data?.version}</dd>
        <dt className="text-muted">Data file</dt>
        <dd className="m-0 break-all font-mono text-[13px]">{i.data?.dataFile}</dd>
        <dt className="text-muted">Safety check</dt>
        <dd className={`m-0 ${i.data && i.data.integrity !== "ok" ? "text-bad" : ""}`}>{i.data ? (i.data.integrity === "ok" ? "Passed when the app opened" : "Failed: contact support") : ""}</dd>
      </dl>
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

export function Settings() {
  return (
    <>
      <PageHead title="Settings" />
      <div className="grid grid-cols-2 items-start gap-[18px]">
        <BusinessCard />
        <div className="grid gap-[18px]">
          <TaxCard />
          <section className="card" aria-labelledby="h-look">
            <h2 id="h-look" className="card-head m-0">
              Appearance
            </h2>
            <div className="card-body">
              <AppearancePanel />
            </div>
          </section>
        </div>
      </div>
      <BackupCard />
      <div className="grid grid-cols-2 items-start gap-[18px]">
        <AboutCard />
        <PrinterCard />
      </div>
    </>
  );
}
