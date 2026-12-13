

import { useEffect, useState } from "react";

type T = { msg: string; bad: boolean; id: number };
const EVENT = "surgicoz:toast";

/** Shows a short message at the top of the screen. */
export function toast(msg: string, bad = false): void {
  window.dispatchEvent(new CustomEvent<T>(EVENT, { detail: { msg, bad, id: Date.now() } }));
}

export function Toaster() {
  const [t, setT] = useState<T | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const on = (e: Event) => {
      setT((e as CustomEvent<T>).detail);
      clearTimeout(timer);
      timer = setTimeout(() => setT(null), 3600);
    };
    window.addEventListener(EVENT, on);
    return () => {
      window.removeEventListener(EVENT, on);
      clearTimeout(timer);
    };
  }, []);
  return (
    <div
      role="status"
      aria-live="polite"
      className={[
        "pointer-events-none fixed left-1/2 top-5 z-[200] w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-[14px] px-5 py-3 text-sm font-semibold text-on-ink shadow-[var(--shadow-pop)] transition-all duration-300 no-print",
        t ? "translate-y-0 opacity-100" : "-translate-y-5 opacity-0",
        t?.bad ? "bg-bad" : "bg-ink",
      ].join(" ")}
    >
      {t?.msg}
    </div>
  );
}
