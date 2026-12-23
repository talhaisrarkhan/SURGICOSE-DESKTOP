import { useState } from "react";
import type { CustomerOption, OrderView } from "@shared/api";
import { formatRs } from "@shared/money";
import { Modal } from "../../components/Modal";
import { act } from "../../components/Dialogs";
import { DeleteAct, Empty, TYPE_LABEL } from "../../components/Kit";
import { toast } from "../../components/Toaster";
import { useApi } from "../../lib/query";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

/**
 * Orders sent from the customer screen, and bills put on hold. Opening one puts it on the bill;
 * nothing moves (stock, money) until the bill is saved.
 */
export function OrdersModal({ onOpen, onClose }: { onOpen: (o: OrderView) => void; onClose: () => void }) {
  const q = useApi(["orders", "waiting"], () => window.api.orders.waiting());
  const orders = q.data ?? [];
  return (
    <Modal title="Waiting orders" sub="Orders from the customer screen, and bills on hold" onClose={onClose} wide>
      {q.data && !orders.length ? <Empty title="No orders waiting">Use Hold on a bill, or open the customer screen.</Empty> : null}
      <ul className="m-0 grid list-none gap-3 p-0">
        {orders.map((o) => (
          <li key={o.id} className="grid gap-2 rounded-2xl border border-line p-4" aria-label={`Order ${o.number}`}>
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1">
                <b className="text-[16px]">{o.customer}</b>
                <span className="sub">
                  {o.source === "hold" ? "On hold" : `Order ${o.number}, customer screen`}, {time(o.createdAt)}
                </span>
              </span>
              <b className="num">{formatRs(o.total)}</b>
              <button type="button" className="btn btn-accent" onClick={() => onOpen(o)}>
                Put on the bill
              </button>
              <DeleteAct what={o.source === "hold" ? "held bill" : `order ${o.number}`} onClick={() => void act(() => window.api.orders.cancel(o.id))} />
            </div>
            <p className="m-0 text-[14.5px]">{o.lines.map((l) => `${l.qty} × ${l.name}`).join(", ")}</p>
            {o.note ? <p className="note">Note: {o.note}</p> : null}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

/**
 * Opens the customer screen for one customer: it shows that customer's prices, and orders
 * are saved for them. With a second display it opens full screen there.
 */
export function CustomerScreenModal({ customers, current, onClose }: { customers: CustomerOption[]; current: string | null; onClose: () => void }) {
  const q = useApi(["customer-screen"], () => window.api.customerScreen.state());
  const state = q.data ?? { open: false, customerId: null };
  const walkIn = customers.find((c) => c.isWalkIn);
  const [who, setWho] = useState(state.open ? (state.customerId ?? walkIn?.id ?? "") : (current ?? walkIn?.id ?? ""));
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      toast(msg);
      onClose();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  };
  const chosen = customers.find((c) => c.id === who);
  const forId = chosen && !chosen.isWalkIn ? chosen.id : null;

  return (
    <Modal
      title="Customer screen"
      onClose={onClose}
      footer={
        <>
          {state.open ? (
            <button type="button" className="btn btn-outline mr-auto" disabled={busy} onClick={() => void run(() => window.api.customerScreen.close(), "Customer screen closed")}>
              Close customer screen
            </button>
          ) : null}
          <button type="button" className="btn btn-accent" disabled={busy || !chosen} onClick={() => void run(() => window.api.customerScreen.open({ customerId: forId }), `Customer screen open for ${chosen?.name}`)}>
            {state.open ? "Switch customer" : "Open customer screen"}
          </button>
        </>
      }
    >
      <p className="note mt-0">
        A screen where the customer picks products and sends an order to you. It shows only the price this customer pays: never cost, other prices or stock counts. With a second
        screen connected, it opens full screen on that screen.
      </p>
      <label className="field">
        <span>Who is ordering</span>
        <select className="input" value={who} onChange={(e) => setWho(e.target.value)}>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {c.isWalkIn ? "" : ` (${TYPE_LABEL[c.type]!.toLowerCase()})`}
            </option>
          ))}
        </select>
      </label>
      {state.open ? <p className="note mb-0">The customer screen is open now. Switching starts a new order on it.</p> : null}
    </Modal>
  );
}
