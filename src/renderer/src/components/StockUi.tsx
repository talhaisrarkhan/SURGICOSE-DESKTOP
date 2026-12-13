import { useState } from "react";
import { Package } from "lucide-react";
import { daysFromToday, formatDate, type IsoDay } from "@shared/dates";
import type { Ageing } from "@shared/api";
import { formatRs } from "@shared/money";
import { expiryState } from "@shared/stock";
import { toast } from "./Toaster";

/** A product's photo from the data file, or a plain icon when it has none. */
export function ProductImage({ id, version, hasPhoto, name, size = "thumb", className = "" }: { id: string; version: number; hasPhoto: boolean; name: string; size?: "thumb" | "large"; className?: string }) {
  if (!hasPhoto) {
    return (
      <span className={`grid place-items-center rounded-lg bg-soft text-muted ${className}`} aria-hidden>
        <Package size={size === "thumb" ? 18 : 40} strokeWidth={1.25} />
      </span>
    );
  }
  return (
    <img
      src={`surgicoz-img://product/${id}/${size}?v=${version}`}
      alt={size === "large" ? `Photo of ${name}` : ""}
      loading="lazy"
      decoding="async"
      className={`rounded-lg bg-white object-contain ${className}`}
    />
  );
}

export function ExpiryChip({ expiry, today, hasExpiry = true }: { expiry: IsoDay | null; today: IsoDay; hasExpiry?: boolean }) {
  const st = expiryState(expiry, today);
  if (st === "none") return <span className="whitespace-nowrap text-muted">{hasExpiry ? "Not recorded" : "No expiry"}</span>;
  if (st === "expired") return <span className="chip chip-bad">Expired {formatDate(expiry)}</span>;
  if (st === "expiring") {
    const d = daysFromToday(expiry!, today);
    return <span className="chip chip-warn">{d === 1 ? "1 day left" : `${d} days left`}</span>;
  }
  return <span className="whitespace-nowrap text-muted">{formatDate(expiry)}</span>;
}

export function Chip({ children, kind }: { children: React.ReactNode; kind?: "bad" | "warn" | "ok" }) {
  return <span className={`chip ${kind ? `chip-${kind}` : ""}`}>{children}</span>;
}

/**
 * Runs an action that changes data. With `confirm`, the first click changes the label to
 * the confirm text and only the second click runs it. The result's message is shown as a toast.
 */
export function ActionButton({
  run,
  label,
  confirm,
  className = "btn btn-outline",
  disabled,
  onDone,
}: {
  run: () => Promise<{ message: string } | null>;
  label: React.ReactNode;
  confirm?: string;
  className?: string;
  disabled?: boolean;
  onDone?: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className={armed ? "btn btn-accent" : className}
      disabled={disabled || pending}
      onBlur={() => setArmed(false)}
      onClick={async (e) => {
        e.stopPropagation();
        if (confirm && !armed) return setArmed(true);
        setArmed(false);
        setPending(true);
        try {
          const r = await run();
          if (r) toast(r.message);
          onDone?.();
        } catch (err) {
          toast((err as Error).message, true);
        } finally {
          setPending(false);
        }
      }}
    >
      {pending ? "Working…" : armed ? confirm : label}
    </button>
  );
}

/** A table with a header row and an empty message. Header text starting with ">" is right-aligned. */
export function Table({ head, children, empty }: { head: string[]; children: React.ReactNode[]; empty: string }) {
  return (
    <div className="table-scroll">
      <table className="tbl">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={h.startsWith(">") ? "r" : undefined}>
                {h.replace(">", "")}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {children.length ? (
            children
          ) : (
            <tr>
              <td colSpan={head.length} className="!py-[22px] text-sm text-muted">
                {empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** A table row that opens something on click or Enter, like a link. */
export function ClickRow({ onOpen, label, children }: { onOpen: () => void; label: string; children: React.ReactNode }) {
  return (
    <tr
      tabIndex={0}
      aria-label={label}
      className="cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("a,button,input,select")) return;
        onOpen();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" && e.target === e.currentTarget) onOpen();
      }}
    >
      {children}
    </tr>
  );
}

/** How old an amount owed is: 0–30, 31–60 and over 60 days. */
export function AgeingBar({ a }: { a: Ageing }) {
  const parts = [
    { label: "0–30 days", v: a.d0to30, color: "var(--ok)" },
    { label: "31–60 days", v: a.d31to60, color: "var(--warn)" },
    { label: "Over 60 days", v: a.over60, color: "var(--bad)" },
  ];
  const total = parts.reduce((s, p) => s + p.v, 0);
  if (!total) return null;
  return (
    <div className="grid gap-1.5" aria-label="How old the amount owed is">
      <span className="flex h-2 gap-[2px] overflow-hidden rounded-full bg-soft" aria-hidden>
        {parts
          .filter((p) => p.v > 0)
          .map((p) => (
            <span key={p.label} className="block h-full" style={{ width: `${(p.v / total) * 100}%`, background: p.color }} />
          ))}
      </span>
      <ul className="m-0 flex list-none flex-wrap gap-x-3 gap-y-0.5 p-0 text-[12px]">
        {parts.map((p) => (
          <li key={p.label} className={`flex items-center gap-1.5 ${p.v ? "" : "text-muted"}`}>
            <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
            {p.label} <b className="font-semibold">{formatRs(p.v)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}
