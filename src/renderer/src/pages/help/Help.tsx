/**
 * Help (§6.15): the licence, About (version, licence, data file), Support export and
 * updates. The Licence page is the same licence card on its own, shown at start-up
 * until a key is entered.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Copy, FolderOpen, KeyRound, LifeBuoy, PackageOpen, RefreshCw } from "lucide-react";
import { formatDateTime } from "@shared/dates";
import { Field } from "../../components/Field";
import { PageHead } from "../../components/Layout";
import { Chip } from "../../components/StockUi";
import { toast } from "../../components/Toaster";
import { errorField, useApi, useSave } from "../../lib/query";

export function LicenceCard({ onSaved }: { onSaved?: () => void }) {
  const lic = useApi(["licence"], () => window.api.licence.status());
  const [f, setF] = useState({ business: "", key: "" });
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (lic.data) setF((x) => ({ ...x, business: x.business || lic.data.business }));
  }, [lic.data]);
  const save = useSave(window.api.licence.save, () => {
    toast("Licence key saved. SURGICOZ is ready to use.");
    setEditing(false);
    setF((x) => ({ ...x, key: "" }));
    onSaved?.();
  });
  const bad = errorField(save.error);
  const d = lic.data;
  const showForm = d && (!d.valid || editing);
  return (
    <section className="card" aria-labelledby="h-licence">
      <h2 id="h-licence" className="card-head m-0 flex items-center gap-2">
        <KeyRound size={18} strokeWidth={1.5} aria-hidden /> Licence
        {d ? <span className="ml-auto">{d.valid ? <Chip kind="ok">Licensed</Chip> : <Chip kind="warn">Read-only</Chip>}</span> : null}
      </h2>
      <div className="card-body grid gap-3.5">
        <div>
          <div className="text-sm text-muted">This PC&apos;s machine ID</div>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <code className="rounded-lg border border-line bg-soft px-3 py-2 font-mono text-[15px] tracking-wide" data-testid="machine-id">
              {d?.machineId ?? "…"}
            </code>
            <button
              type="button"
              className="btn btn-outline"
              disabled={!d}
              onClick={() => d && void window.api.app.copy(d.machineId).then(() => toast("Machine ID copied"))}
            >
              <Copy size={16} strokeWidth={1.5} aria-hidden /> Copy
            </button>
          </div>
        </div>
        {d?.valid && !editing ? (
          <>
            <p className="note note-ok m-0">Licensed to {d.business}.</p>
            <div>
              <button type="button" className="btn btn-outline" onClick={() => setEditing(true)}>
                Change licence key
              </button>
            </div>
          </>
        ) : null}
        {showForm ? (
          <form
            className="grid gap-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              save.mutate(f);
            }}
          >
            {!d.valid ? (
              <p className="note m-0">
                Send the machine ID above to SURGICOZ. You will get a licence key for this PC. Until it is entered, everything opens and backups still work, but new bills and
                other changes can&apos;t be saved.
              </p>
            ) : null}
            {d.hasKey && !d.valid ? <p className="note note-bad m-0">The saved key does not match this PC. Enter the key for this PC.</p> : null}
            <Field label="Business name (exactly as on the licence)" value={f.business} onChange={(e) => setF({ ...f, business: e.target.value })} invalid={bad === "business"} required />
            <label className="field">
              <span>Licence key</span>
              <textarea
                className="input min-h-20 py-2 font-mono text-[13px]"
                value={f.key}
                onChange={(e) => setF({ ...f, key: e.target.value })}
                spellCheck={false}
                autoComplete="off"
                aria-invalid={bad === "key"}
                required
              />
            </label>
            <div className="flex gap-2.5">
              <button className="btn btn-accent" disabled={save.isPending}>
                {save.isPending ? "Checking…" : "Save licence key"}
              </button>
              {editing ? (
                <button type="button" className="btn btn-outline" onClick={() => setEditing(false)}>
                  Cancel
                </button>
              ) : null}
            </div>
          </form>
        ) : null}
      </div>
    </section>
  );
}

function AboutCard() {
  const i = useApi(["app", "info"], () => window.api.app.info());
  const lic = useApi(["licence"], () => window.api.licence.status());
  return (
    <section className="card" aria-labelledby="h-about">
      <h2 id="h-about" className="card-head m-0">
        About SURGICOZ
      </h2>
      <dl className="card-body m-0 grid grid-cols-[160px_1fr] items-center gap-x-4 gap-y-2.5 text-sm">
        <dt className="text-muted">Version</dt>
        <dd className="m-0" data-testid="app-version">
          {i.data?.version}
        </dd>
        <dt className="text-muted">Licence</dt>
        <dd className="m-0">{lic.data ? (lic.data.valid ? `Licensed to ${lic.data.business}` : lic.data.hasKey ? "Key does not match this PC (read-only)" : "No key entered (read-only)") : ""}</dd>
        <dt className="text-muted">Data file</dt>
        <dd className="m-0 flex flex-wrap items-center gap-2.5">
          <span className="break-all font-mono text-[13px]">{i.data?.dataFile}</span>
          <button type="button" className="btn btn-outline" onClick={() => void window.api.app.showDataFile()}>
            <FolderOpen size={16} strokeWidth={1.5} aria-hidden /> Show in folder
          </button>
        </dd>
        <dt className="text-muted">Safety check</dt>
        <dd className={`m-0 ${i.data && i.data.integrity !== "ok" ? "text-bad" : ""}`}>{i.data ? (i.data.integrity === "ok" ? "Passed when the app opened" : "Failed: contact support") : ""}</dd>
      </dl>
    </section>
  );
}

function SupportExportCard() {
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<{ path: string; name: string } | null>(null);
  const nav = useNavigate();
  return (
    <section className="card" aria-labelledby="h-export">
      <h2 id="h-export" className="card-head m-0">
        Support export
      </h2>
      <div className="card-body grid gap-3.5">
        <p className="note m-0">
          If SURGICOZ support asks for it, this saves one zip file on your Desktop with a fresh backup of your data and the app&apos;s log files. Send it to SURGICOZ
          only: it contains your business data.
        </p>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            className="btn btn-accent"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              window.api.app
                .supportExport()
                .then((r) => {
                  setMade(r);
                  toast(`Saved to Desktop: ${r.name}`);
                })
                .catch((e: Error) => toast(e.message, true))
                .finally(() => setBusy(false));
            }}
          >
            <PackageOpen size={16} strokeWidth={1.5} aria-hidden /> {busy ? "Saving…" : "Save support file to Desktop"}
          </button>
          {made ? (
            <button type="button" className="btn btn-outline" onClick={() => void window.api.app.showExport(made.path)}>
              <FolderOpen size={16} strokeWidth={1.5} aria-hidden /> Show file
            </button>
          ) : null}
          <button type="button" className="btn btn-outline" onClick={() => nav("/support")}>
            <LifeBuoy size={16} strokeWidth={1.5} aria-hidden /> Ask a question
          </button>
        </div>
        {made ? <p className="note note-ok m-0">Saved: {made.path}</p> : null}
      </div>
    </section>
  );
}

const UPDATE_TEXT = {
  dev: "Updates are only checked in the installed app.",
  idle: "Checks once a day when the internet is on.",
  checking: "Checking…",
  none: "You have the newest version.",
  downloading: "Downloading in the background…",
  ready: "Ready to install.",
  error: "Could not check (probably offline). It will try again later.",
} as const;

function UpdatesCard() {
  const u = useApi(["update"], () => window.api.update.state());
  const s = u.data;
  return (
    <section className="card" aria-labelledby="h-updates">
      <h2 id="h-updates" className="card-head m-0">
        Updates
      </h2>
      <div className="card-body grid gap-3.5">
        <p className="note m-0">
          {s ? (s.status === "downloading" || s.status === "ready" ? `Version ${s.version}: ${UPDATE_TEXT[s.status]}` : UPDATE_TEXT[s.status]) : ""}
          {s?.checkedAt ? ` Last checked ${formatDateTime(s.checkedAt)}.` : ""}
        </p>
        <p className="note m-0">No internet? An installer from a USB drive updates SURGICOZ too. Your data stays.</p>
        <div className="flex gap-2.5">
          {s?.status === "ready" ? (
            <button type="button" className="btn btn-accent" onClick={() => void window.api.update.install()}>
              Back up and restart to update
            </button>
          ) : (
            <button type="button" className="btn btn-outline" disabled={!s || s.status === "dev" || s.status === "checking" || s.status === "downloading"} onClick={() => void window.api.update.check()}>
              <RefreshCw size={16} strokeWidth={1.5} aria-hidden /> Check for updates
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function Help() {
  return (
    <>
      <PageHead title="Help" sub="Licence, version, and a file to send SURGICOZ support." />
      <div className="grid grid-cols-2 items-start gap-[18px]">
        <div className="grid gap-[18px]">
          <LicenceCard />
          <SupportExportCard />
        </div>
        <div className="grid gap-[18px]">
          <AboutCard />
          <UpdatesCard />
        </div>
      </div>
    </>
  );
}

/** Shown at start-up while there is no valid licence. */
export function LicencePage() {
  const nav = useNavigate();
  return (
    <>
      <PageHead title="Enter your licence key" sub="Welcome to SURGICOZ. One step before you start." />
      <div className="grid max-w-[760px] gap-[18px]">
        <LicenceCard onSaved={() => nav("/")} />
        <div>
          <button type="button" className="btn btn-outline" onClick={() => nav("/")}>
            Continue read-only for now
          </button>
        </div>
      </div>
    </>
  );
}
