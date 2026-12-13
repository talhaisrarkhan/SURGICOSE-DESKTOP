import { useEffect, useRef, useState } from "react";
import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
import { ACCENTS, MODES, type Mode } from "@shared/appearance";
import { useAppearance } from "../lib/appearance";

const MODE_ICON: Record<Mode, typeof Sun> = { light: Sun, dark: Moon, system: Monitor };

/** Mode + accent controls (§6.12). Saved on this PC; printouts are always black on white. */
export function AppearancePanel({ compact }: { compact?: boolean }) {
  const [cur, set] = useAppearance();
  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <span id="ap-mode" className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
          Mode
        </span>
        <div role="radiogroup" aria-labelledby="ap-mode" className="grid grid-cols-3 overflow-hidden rounded-xl border border-line">
          {MODES.map(({ key, label }) => {
            const Icon = MODE_ICON[key];
            const on = cur.mode === key;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set({ mode: key })}
                className={`flex min-h-11 items-center justify-center gap-2 border-r border-line text-[13px] font-semibold last:border-r-0 transition-colors ${on ? "bg-ink text-on-ink" : "text-ink hover:bg-soft"}`}
              >
                <Icon size={16} strokeWidth={1.5} aria-hidden /> {label}
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-2">
        <span id="ap-accent" className="font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-muted">
          Accent colour
        </span>
        <div role="radiogroup" aria-labelledby="ap-accent" className={`grid gap-1 ${compact ? "grid-cols-5" : "grid-cols-[repeat(auto-fill,minmax(64px,1fr))]"}`}>
          {ACCENTS.map(({ key, label, swatch }) => {
            const on = cur.accent === key;
            return (
              <button key={key} type="button" role="radio" aria-checked={on} aria-label={label} onClick={() => set({ accent: key })} className="group grid min-h-11 justify-items-center gap-1.5 rounded-xl py-1.5 text-[12px] hover:bg-soft">
                <span
                  className={`grid size-9 place-items-center rounded-full text-white transition-transform group-hover:scale-105 ${on ? "ring-2 ring-ink ring-offset-2 ring-offset-paper" : ""}`}
                  style={{ background: swatch }}
                  aria-hidden
                >
                  {on ? <Check size={16} strokeWidth={2.5} /> : null}
                </span>
                <span className={on ? "font-semibold text-ink" : "text-muted"}>{label}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p className="m-0 font-mono text-[11px] leading-relaxed text-muted">Saved on this PC. Printouts always print in black on white.</p>
    </div>
  );
}

/** Sidebar footer button that opens the panel in a popover. */
export function AppearanceButton() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={box} className="relative">
      <button type="button" className="btn btn-outline w-full justify-start" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((v) => !v)}>
        <Palette size={18} strokeWidth={1.5} aria-hidden /> Appearance
      </button>
      {open ? (
        <div role="dialog" aria-label="Appearance" className="absolute bottom-full left-0 z-50 mb-2 w-[340px] animate-pop rounded-[20px] border border-line bg-paper p-5 shadow-[var(--shadow-pop)]">
          <AppearancePanel compact />
        </div>
      ) : null}
    </div>
  );
}
