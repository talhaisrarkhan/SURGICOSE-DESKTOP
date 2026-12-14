import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, Minus, Plus, Search, ShoppingBag, Trash2 } from "lucide-react";
import type { KioskData, KioskItem } from "@shared/api";
import { formatRs } from "@shared/money";
import { ProductImage } from "../components/StockUi";

type Line = { id: string; qty: number };
const RESET_AFTER_MS = 30_000;

/**
 * The customer screen (a second window on the shop PC): the customer picks products at their
 * own price and sends the order to the counter. It can reach nothing else in the app: its
 * only bridge is window.kiosk (list + send order). The app prices the order itself.
 */
export function CustomerApp() {
  const [data, setData] = useState<KioskData | null>(null);
  const [error, setError] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const who = useRef<string | null>(null);

  const startOver = useCallback(() => {
    setLines([]);
    setName("");
    setNote("");
    setQ("");
    setCat(null);
    setProblem("");
    setSent(null);
  }, []);

  const load = useCallback(async () => {
    try {
      const d = await window.kiosk.data();
      // Opened for another customer: a fresh order.
      if (who.current !== null && who.current !== d.customer.name) startOver();
      who.current = d.customer.name;
      setData(d);
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [startOver]);

  useEffect(() => {
    void load();
    return window.kiosk.onChange(() => void load());
  }, [load]);

  // The thank-you screen goes back to the start on its own.
  useEffect(() => {
    if (sent === null) return;
    const t = setTimeout(startOver, RESET_AFTER_MS);
    return () => clearTimeout(t);
  }, [sent, startOver]);

  const items = useMemo(() => new Map((data?.items ?? []).map((i) => [i.id, i])), [data]);
  // Items that sold out meanwhile drop off; quantities stay within what can be sold.
  const live = lines.filter((l) => items.has(l.id)).map((l) => ({ ...l, qty: Math.min(l.qty, items.get(l.id)!.max) }));
  const total = live.reduce((s, l) => s + l.qty * items.get(l.id)!.price, 0);
  const count = live.reduce((s, l) => s + l.qty, 0);

  if (error) return <Centered title="This screen is not ready" body={error} />;
  if (!data) return <Centered title="Loading…" body="" />;

  if (sent !== null) {
    return (
      <main className="grid min-h-screen place-items-center bg-page p-8">
        <div className="card grid max-w-[560px] justify-items-center gap-4 p-10 text-center">
          <CheckCircle2 size={56} strokeWidth={1.25} className="text-ok" aria-hidden />
          <h1 className="m-0 text-[30px] font-semibold">Thank you! Your order is sent.</h1>
          <p className="m-0 text-[18px]">
            Order number <b className="text-[26px]">{sent}</b>
          </p>
          <p className="m-0 text-muted">Please go to the counter. We will prepare your bill.</p>
          <button type="button" className="btn btn-accent btn-md" onClick={startOver}>
            Start a new order
          </button>
        </div>
      </main>
    );
  }

  const ql = q.trim().toLowerCase();
  const shown = data.items.filter((i) => (!cat || i.categoryId === cat) && (!ql || `${i.name} ${i.sku}`.toLowerCase().includes(ql)));
  const qtyOf = (id: string) => live.find((l) => l.id === id)?.qty ?? 0;
  const setQty = (i: KioskItem, qty: number) =>
    setLines((ls) => {
      const n = Math.max(0, Math.min(i.max, qty));
      if (!n) return ls.filter((l) => l.id !== i.id);
      return ls.some((l) => l.id === i.id) ? ls.map((l) => (l.id === i.id ? { ...l, qty: n } : l)) : [...ls, { id: i.id, qty: n }];
    });

  async function send() {
    setSending(true);
    setProblem("");
    try {
      const r = await window.kiosk.order({ name, note, lines: live.map((l) => ({ productId: l.id, qty: l.qty })) });
      setSent(r.number);
    } catch (e) {
      setProblem((e as Error).message);
      void load();
    } finally {
      setSending(false);
    }
  }

  const needName = data.customer.isWalkIn && !name.trim();

  return (
    <div className="grid min-h-screen grid-cols-[minmax(0,1fr)_400px] bg-page">
      <main className="grid content-start gap-4 p-7">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="m-0 text-[14px] text-muted">{data.business.name}</p>
            <h1 className="m-0 text-[30px] font-semibold tracking-[-0.02em]">{data.customer.isWalkIn ? "Welcome! Choose what you need." : `Welcome, ${data.customer.name}`}</h1>
          </div>
          <p className="m-0 text-[14px] text-muted">Tap a product to add it to your order.</p>
        </header>
        <label className="relative block">
          <span className="sr-only">Search products</span>
          <Search size={20} strokeWidth={1.5} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <input className="input !h-14 !pl-12 !text-[17px]" placeholder="Search products" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" spellCheck={false} />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Categories">
          <button type="button" className={`chip-pill ${cat === null ? "is-on" : ""}`} aria-pressed={cat === null} onClick={() => setCat(null)}>
            All
          </button>
          {data.categories
            .filter((c) => data.items.some((i) => i.categoryId === c.id))
            .map((c) => (
              <button key={c.id} type="button" className={`chip-pill ${cat === c.id ? "is-on" : ""}`} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                {c.name}
              </button>
            ))}
        </div>
        <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3 p-0">
          {shown.map((i) => {
            const n = qtyOf(i.id);
            return (
              <li key={i.id}>
                <button
                  type="button"
                  className={`card flex h-full w-full flex-col gap-2 p-3 text-left transition hover:border-ink/30 ${n ? "!border-accent" : ""}`}
                  onClick={() => setQty(i, n + 1)}
                  disabled={n >= i.max}
                  aria-label={`Add ${i.name}, ${formatRs(i.price)}${n ? `, ${n} in your order` : ""}`}
                >
                  <ProductImage id={i.id} version={i.imageVersion} hasPhoto={i.hasPhoto} name={i.name} className="aspect-[4/3] w-full" />
                  <span className="text-[15px] font-medium leading-snug">
                    {i.name} <span className="font-normal text-muted">{i.unit}</span>
                  </span>
                  <span className="mt-auto flex items-baseline justify-between gap-2">
                    <b className="text-[16px] font-semibold">{formatRs(i.price)}</b>
                    {n ? <span className="chip chip-ok">{n} added</span> : <span className="text-[13px] text-muted">Add</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!shown.length ? <p className="note">Nothing matches. Try a shorter word, or ask at the counter.</p> : null}
      </main>

      <aside aria-label="Your order" className="sticky top-0 flex h-screen flex-col gap-3 border-l border-line bg-paper p-5">
        <h2 className="m-0 flex items-center gap-2 text-[20px] font-semibold">
          <ShoppingBag size={22} strokeWidth={1.5} aria-hidden /> Your order
        </h2>
        {!live.length ? (
          <p className="note rounded-2xl border border-dashed border-line p-5 text-center">Your order is empty. Tap a product to add it.</p>
        ) : (
          <ul className="m-0 grid min-h-0 flex-1 list-none content-start gap-2 overflow-auto p-0">
            {live.map((l) => {
              const i = items.get(l.id)!;
              return (
                <li key={l.id} className="grid gap-2 rounded-2xl border border-line p-3">
                  <div className="flex items-start gap-2">
                    <span className="flex-1 text-[14px] font-medium leading-snug">
                      {i.name} <span className="font-normal text-muted">{i.unit}</span>
                    </span>
                    <button type="button" className="icon-btn -mr-1 -mt-1" aria-label={`Remove ${i.name}`} onClick={() => setQty(i, 0)}>
                      <Trash2 size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" className="icon-btn" aria-label={`One less ${i.name}`} onClick={() => setQty(i, l.qty - 1)}>
                      <Minus size={16} strokeWidth={1.5} />
                    </button>
                    <input
                      className="input w-20 text-center"
                      inputMode="numeric"
                      aria-label={`How many ${i.name}`}
                      value={l.qty}
                      onChange={(e) => setQty(i, Number(e.target.value.replace(/\D/g, "")) || 1)}
                    />
                    <button type="button" className="icon-btn" aria-label={`One more ${i.name}`} disabled={l.qty >= i.max} onClick={() => setQty(i, l.qty + 1)}>
                      <Plus size={16} strokeWidth={1.5} />
                    </button>
                    <b className="ml-auto text-[14px]">{formatRs(l.qty * i.price)}</b>
                  </div>
                  {l.qty >= i.max ? <span className="text-[12px] text-warn">That is all we have right now.</span> : null}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-auto grid gap-3 border-t border-line pt-3">
          <div className="flex items-baseline justify-between text-[18px] font-semibold">
            <span>
              Total <span className="text-[13px] font-normal text-muted">({count} items)</span>
            </span>
            <span>{formatRs(total)}</span>
          </div>
          {data.taxBp ? <p className="note m-0">Sales tax of {data.taxBp / 100}% is added on the bill.</p> : null}
          {data.customer.isWalkIn ? (
            <label className="field">
              <span>Your name</span>
              <input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} autoComplete="off" />
            </label>
          ) : null}
          <label className="field">
            <span>Note for the counter (optional)</span>
            <input className="input" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
          </label>
          {problem ? (
            <p className="m-0 text-[14px] text-bad" role="alert">
              {problem}
            </p>
          ) : null}
          <button type="button" className="btn btn-accent btn-md w-full" disabled={!live.length || needName || sending} onClick={() => void send()}>
            {sending ? "Sending…" : needName && live.length ? "Write your name to send" : "Send order to the counter"}
          </button>
          <p className="note m-0 text-center">You pay at the counter. Prices can change.</p>
        </div>
      </aside>
    </div>
  );
}

function Centered({ title, body }: { title: string; body: string }) {
  return (
    <main className="grid min-h-screen place-items-center bg-page p-8 text-center">
      <div>
        <h1 className="m-0 text-[26px] font-semibold">{title}</h1>
        {body ? <p className="note">{body}</p> : null}
      </div>
    </main>
  );
}
