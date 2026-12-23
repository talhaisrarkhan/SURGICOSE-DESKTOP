import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

/** A dialog: Escape and the backdrop close it, focus stays inside, and goes back on close. */
export function Modal({ title, sub, onClose, children, footer, wide }: { title: string; sub?: React.ReactNode; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>("[data-autofocus], input, select, textarea") ?? box.current?.querySelector<HTMLElement>("button");
    first?.focus({ preventScroll: true });
    return () => back?.focus?.({ preventScroll: true });
  }, []);
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
    }
    if (e.key === "Tab" && box.current) {
      const f = [...box.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input,select,textarea,[tabindex]:not([tabindex='-1'])")];
      if (!f.length) return;
      const [a, z] = [f[0], f[f.length - 1]];
      if (e.shiftKey && document.activeElement === a) {
        e.preventDefault();
        z.focus();
      } else if (!e.shiftKey && document.activeElement === z) {
        e.preventDefault();
        a.focus();
      }
    }
  }
  return (
    <div className="fixed inset-0 z-[100] grid place-items-center bg-[var(--backdrop)] p-4 backdrop-blur-[10px] no-print" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={onKeyDown}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} className={`flex max-h-[calc(100dvh-32px)] w-full animate-rise flex-col overflow-hidden rounded-[24px] border border-line-strong bg-paper ${wide ? "max-w-[960px]" : "max-w-[640px]"}`}>
        <div className="flex items-center justify-between border-b border-line py-3.5 pl-6 pr-3.5">
          <div>
            <h2 id={id} className="m-0 text-xl font-semibold">
              {title}
            </h2>
            {sub ? <p className="m-0 mt-0.5 text-[14.5px] text-muted">{sub}</p> : null}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} strokeWidth={1.5} aria-hidden />
          </button>
        </div>
        <div className="grid content-start gap-4 overflow-auto px-6 py-5">{children}</div>
        {footer ? <div className="flex flex-wrap justify-end gap-2.5 border-t border-line px-6 py-3.5">{footer}</div> : null}
      </div>
    </div>
  );
}
