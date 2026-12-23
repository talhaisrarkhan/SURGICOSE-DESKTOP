import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ArrowLeft, ChevronLeft, ChevronRight, Pencil, Search, Trash2, type LucideIcon } from "lucide-react";
import { formatDate, today, type IsoDay } from "@shared/dates";
import { formatRs } from "@shared/money";

/** Small parts shared by every screen: search box, filter chips, tabs, edit and delete buttons. */

export const METHOD: Record<string, string> = { cash: "Cash", jazzcash: "JazzCash", bank: "Bank", credit: "Credit" };
export const PAY_METHODS = ["cash", "jazzcash", "bank"] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const TYPE_LABEL: Record<string, string> = { hospital: "Hospital", pharmacy: "Pharmacy", person: "Person", walkin: "Walk-in" };

/** "13 Dec", with the year only when it isn't this year. */
export function shortDate(d: IsoDay | null | undefined): string {
  if (!d) return "";
  const s = formatDate(d);
  return d.slice(0, 4) === today().slice(0, 4) ? s.replace(/ \d{4}$/, "") : s;
}

/** Reads and changes the screen's settings in the address, so Back and links keep them. */
export function useUrl() {
  const [sp, setSp] = useSearchParams();
  const patch = (p: Record<string, string | null>) =>
    setSp(
      (cur) => {
        const n = new URLSearchParams(cur);
        for (const [k, v] of Object.entries(p)) if (v === null || v === "") n.delete(k);
        else n.set(k, v);
        return n;
      },
      { replace: true },
    );
  return { sp, patch };
}

export function SearchBox({ value, onChange, placeholder, icon: Icon = Search, ...rest }: { value: string; onChange: (v: string) => void; placeholder: string; icon?: LucideIcon; ref?: React.Ref<HTMLInputElement> } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  return (
    <label className="find">
      <span className="sr-only">{placeholder}</span>
      <Icon size={18} strokeWidth={1.75} aria-hidden />
      <input className="input" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} {...rest} />
    </label>
  );
}

export function Chips<K extends string>({ items, value, onChange, label }: { items: [K, string][]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" className={`chip-pill ${value === k ? "is-on" : ""}`} aria-pressed={value === k} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function Tabs<K extends string>({ items, value, onChange, label }: { items: [K, string][]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} className={value === k ? "is-on" : ""} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function IconAct({ icon: Icon, label, onClick, danger }: { icon: LucideIcon; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" className={`act ${danger ? "act-bad" : ""}`} title={label} aria-label={label} onClick={onClick}>
      <Icon size={18} strokeWidth={1.75} aria-hidden />
    </button>
  );
}
export const EditAct = ({ what, onClick }: { what: string; onClick: () => void }) => <IconAct icon={Pencil} label={`Edit ${what}`} onClick={onClick} />;
export const DeleteAct = ({ what, onClick }: { what: string; onClick: () => void }) => <IconAct icon={Trash2} label={`Delete ${what}`} danger onClick={onClick} />;
export const Acts = ({ children }: { children: React.ReactNode }) => <span className="acts">{children}</span>;

export function Empty({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children}
    </div>
  );
}

/** The heading of a page about one thing: a back button, its name, and its buttons. */
export function SubHead({ back, backLabel, title, sub, children }: { back: string; backLabel: string; title: string; sub?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header className="page-head no-print">
      <Link to={back} className="act" title={backLabel} aria-label={`Back to ${backLabel}`}>
        <ArrowLeft size={20} strokeWidth={1.75} aria-hidden />
      </Link>
      <div className="flex-[1_1_220px]">
        <h1 className="page-title">{title}</h1>
        {sub ? <p className="m-0 mt-1 text-muted">{sub}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap gap-2.5">{children}</div> : null}
    </header>
  );
}

/** Shown when a page's subject was deleted (or an old link is opened). */
export function Gone({ what, back }: { what: string; back: string }) {
  return (
    <section className="card">
      <Empty title={what}>
        <span>You can bring it back from Deleted items.</span>
        <span className="mt-2 flex gap-2.5">
          <Link to={back} className="btn btn-outline">
            Go back
          </Link>
          <Link to="/deleted" className="btn btn-outline">
            Deleted items
          </Link>
        </span>
      </Empty>
    </section>
  );
}

export const PER_PAGE = 50;
/** Long lists, 50 at a time. Returns the rows to show and the pager to put under them. */
export function usePager<T>(rows: T[]): [T[], React.ReactNode] {
  const [at, setAt] = useState(0);
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const page = Math.min(at, pages - 1);
  return [rows.slice(page * PER_PAGE, page * PER_PAGE + PER_PAGE), <Pager key="pager" page={page} pages={pages} count={rows.length} go={setAt} />];
}
export function Pager({ page, pages, count, go }: { page: number; pages: number; count: number; go: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="pager">
      <span className="flex-1 text-muted">
        {page * PER_PAGE + 1} to {Math.min(count, (page + 1) * PER_PAGE)} of {count}
      </span>
      <button type="button" className="act" disabled={!page} aria-label="Previous page" onClick={() => go(page - 1)}>
        <ChevronLeft size={20} strokeWidth={1.75} aria-hidden />
      </button>
      <button type="button" className="act" disabled={page + 1 >= pages} aria-label="Next page" onClick={() => go(page + 1)}>
        <ChevronRight size={20} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  );
}

/** What a customer owes: an amount, "advance", or clear. */
export function OwesYou({ n }: { n: number }) {
  if (n > 0) return <b>{formatRs(n)}</b>;
  return n < 0 ? <span className="text-ok">{formatRs(-n)} advance</span> : <span className="text-muted">Clear</span>;
}
export function YouOwe({ n }: { n: number }) {
  if (n > 0) return <b>{formatRs(n)}</b>;
  return n < 0 ? <span className="text-ok">They owe you {formatRs(-n)}</span> : <span className="text-muted">Clear</span>;
}

/** Two to four choices side by side. */
export function Segment<K extends string>({ label, items, value, onChange }: { label: string; items: [K, string][]; value: K; onChange: (k: K) => void }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {items.map(([k, l]) => (
        <button key={k} type="button" className={value === k ? "is-on" : ""} aria-pressed={value === k} onClick={() => onChange(k)}>
          {l}
        </button>
      ))}
    </div>
  );
}

export function SelectField({ label, value, onChange, items, hint, className }: { label: string; value: string; onChange: (v: string) => void; items: [string, string][]; hint?: string; className?: string }) {
  return (
    <label className={`field ${className ?? ""}`}>
      <span>{label}</span>
      <select className="input" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {items.map(([k, l]) => (
          <option key={k} value={k}>
            {l}
          </option>
        ))}
      </select>
      {hint ? <small className="mt-1 block text-[13px] text-muted">{hint}</small> : null}
    </label>
  );
}
export const PAY_ITEMS: [string, string][] = PAY_METHODS.map((m) => [m, METHOD[m]!]);
