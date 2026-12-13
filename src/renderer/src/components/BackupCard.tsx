import { useState } from "react";
import { AlertTriangle, DatabaseBackup, FileArchive, FolderOpen, FolderPlus, History, X } from "lucide-react";
import type { RestoreInfo } from "@shared/api";
import { formatDate, formatDateTime } from "@shared/dates";
import { useApi, useSave } from "../lib/query";
import { Modal } from "./Modal";
import { toast } from "./Toaster";

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

/** Settings → Backup (§6.13). */
export function BackupCard() {
  const st = useApi(["backup", "status"], () => window.api.backup.status());
  const s = st.data;
  const now = useSave(() => window.api.backup.now(), (r) => toast(r.message, r.message.includes("not found")));
  const choose = useSave(() => window.api.backup.chooseSecondFolder(), (r) => r && toast("Second folder saved, and a backup copied there"));
  const clear = useSave(() => window.api.backup.clearSecondFolder(), () => toast("Second folder removed"));
  const open = useSave(() => window.api.backup.openFolder());
  const exp = useSave(() => window.api.backup.exportAll(), (r) => r && toast("Saved " + r.path));
  const pick = useSave(() => window.api.backup.pickRestore(), (r) => r && setRestore(r));
  const [restore, setRestore] = useState<RestoreInfo | null>(null);
  const doRestore = useSave(() => window.api.backup.restore());

  return (
    <section className="card" aria-labelledby="h-backup">
      <div className="card-head">
        <h2 id="h-backup" className="m-0 text-[15px] font-semibold">
          Backup
        </h2>
        {s?.secondaryMissing ? (
          <span className="chip chip-bad inline-flex items-center gap-1.5">
            <AlertTriangle size={14} strokeWidth={1.5} aria-hidden /> Second folder not found
          </span>
        ) : null}
      </div>
      <div className="card-body grid gap-4">
        <p className="note">The app backs up by itself when it opens, every 3 hours, and when it closes. It keeps the newest 30 automatic backups.</p>
        {s ? (
          <dl className="m-0 grid grid-cols-[170px_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">Last backup</dt>
            <dd className="m-0">{s.last ? `${formatDateTime(s.last.at)} (${mb(s.last.sizeBytes)})` : "None yet"}</dd>
            <dt className="text-muted">On this PC</dt>
            <dd className="m-0 break-all font-mono text-[13px]">{s.primary}</dd>
            <dt className="text-muted">Second folder</dt>
            <dd className={`m-0 break-all ${s.secondaryMissing ? "text-bad" : ""}`}>
              {s.secondary ? (
                <>
                  <span className="font-mono text-[13px]">{s.secondary}</span>
                  <br />
                  <small className={s.secondaryMissing || s.secondaryStale ? "text-bad" : "text-muted"}>
                    {s.secondaryMissing ? "Not found. Plug in the drive; until then backups are only on this PC." : s.lastSecondaryAt ? `Last copy ${formatDateTime(s.lastSecondaryAt)}` : "No copy yet"}
                  </small>
                </>
              ) : (
                <span className="text-bad">Not set. Choose a USB drive or a Google Drive / OneDrive folder.</span>
              )}
            </dd>
          </dl>
        ) : null}
        <div className="flex flex-wrap gap-2.5">
          <button className="btn btn-accent" onClick={() => now.mutate(undefined)} disabled={now.isPending}>
            <DatabaseBackup size={16} strokeWidth={1.5} aria-hidden /> {now.isPending ? "Backing up…" : "Back up now"}
          </button>
          <button className="btn btn-outline" onClick={() => open.mutate(undefined)}>
            <FolderOpen size={16} strokeWidth={1.5} aria-hidden /> Open backup folder
          </button>
          <button className="btn btn-outline" onClick={() => choose.mutate(undefined)} disabled={choose.isPending}>
            <FolderPlus size={16} strokeWidth={1.5} aria-hidden /> {s?.secondary ? "Change second folder" : "Choose second folder"}
          </button>
          {s?.secondary ? (
            <button className="btn btn-outline" onClick={() => clear.mutate(undefined)}>
              <X size={16} strokeWidth={1.5} aria-hidden /> Remove second folder
            </button>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2.5 border-t border-line pt-4">
          <button className="btn btn-outline" onClick={() => pick.mutate(undefined)} disabled={pick.isPending}>
            <History size={16} strokeWidth={1.5} aria-hidden /> Restore from a backup…
          </button>
          <button className="btn btn-outline" onClick={() => exp.mutate(undefined)} disabled={exp.isPending}>
            <FileArchive size={16} strokeWidth={1.5} aria-hidden /> {exp.isPending ? "Exporting…" : "Export everything"}
          </button>
        </div>
        <p className="note">Export everything saves one zip with your data file and an Excel copy of every table.</p>
      </div>
      {restore ? (
        <Modal
          title="Restore this backup?"
          onClose={() => !doRestore.isPending && setRestore(null)}
          footer={
            <>
              <button className="btn btn-outline" onClick={() => setRestore(null)} disabled={doRestore.isPending}>
                Cancel
              </button>
              <button className="btn btn-accent" onClick={() => doRestore.mutate(undefined)} disabled={doRestore.isPending}>
                {doRestore.isPending ? "Restoring…" : "Restore and restart"}
              </button>
            </>
          }
        >
          <dl className="m-0 grid grid-cols-[150px_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted">File</dt>
            <dd className="m-0 break-all font-mono text-[13px]">{restore.file}</dd>
            {restore.takenAt ? (
              <>
                <dt className="text-muted">Taken</dt>
                <dd className="m-0">{`${formatDate(restore.takenAt.slice(0, 10))}, ${restore.takenAt.slice(11)}`}</dd>
              </>
            ) : null}
            <dt className="text-muted">Business</dt>
            <dd className="m-0">{restore.businessName}</dd>
            <dt className="text-muted">Holds</dt>
            <dd className="m-0">
              {restore.products} products, {restore.bills} bills{restore.lastActivity ? `, last entry ${formatDate(restore.lastActivity)}` : ""}
            </dd>
          </dl>
          <p className="note note-bad flex gap-2">
            <AlertTriangle size={16} strokeWidth={1.5} className="mt-0.5 flex-none" aria-hidden />
            Everything entered after this backup will be replaced. The app first saves a backup of the data as it is now, then restarts.
          </p>
        </Modal>
      ) : null}
    </section>
  );
}
