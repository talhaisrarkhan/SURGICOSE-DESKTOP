import { useEffect, useRef, useState } from "react";

type T = { msg: string; bad: boolean; id: number; undo: number | null; onUndo?: () => void };
const EVENT = "surgicoz:toast";

/**
 * Shows a short message at the bottom of the screen. When it is about a change that was just
 * saved, it has an Undo button; `onUndo` runs after the change was undone.
 */
export function toast(msg: string, bad = false, onUndo?: () => void): void {
  const undo = bad ? null : window.api.undo.take();
  window.dispatchEvent(new CustomEvent<T>(EVENT, { detail: { msg, bad, id: Date.now(), undo, onUndo: undo ? onUndo : undefined } }));
}

/** A message about something only on screen (nothing was saved), with its own way back. */
export function toastWithUndo(msg: string, onUndo: () => void): void {
  window.dispatchEvent(new CustomEvent<T>(EVENT, { detail: { msg, bad: false, id: Date.now(), undo: null, onUndo } }));
}

export function Toaster() {
  const [t, setT] = useState<T | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const on = (e: Event) => {
      const next = (e as CustomEvent<T>).detail;
      setT(next);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setT(null), next.undo || next.onUndo ? 8000 : next.bad ? 5000 : 3600);
    };
    window.addEventListener(EVENT, on);
    return () => {
      window.removeEventListener(EVENT, on);
      clearTimeout(timer.current);
    };
  }, []);

  async function undo(x: T) {
    setT(null);
    if (!x.undo) return x.onUndo?.();
    try {
      const r = await window.api.undo.run(x.undo);
      x.onUndo?.();
      toast(r.message);
    } catch (e) {
      toast((e as Error).message, true);
    }
  }

  return (
    <div role="status" aria-live="polite" className={`toast no-print ${t ? "is-on" : ""} ${t?.bad ? "is-bad" : ""}`}>
      <span>{t?.msg}</span>
      {t?.undo || t?.onUndo ? (
        <button type="button" onClick={() => void undo(t)}>
          Undo
        </button>
      ) : null}
    </div>
  );
}
