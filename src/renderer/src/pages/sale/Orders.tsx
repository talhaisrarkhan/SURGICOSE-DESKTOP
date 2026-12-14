import { useState } from "react";
import type { CustomerOption, CustomerScreenState, OrderView } from "@shared/api";
import { formatRs } from "@shared/money";
import { Modal } from "../../components/Modal";
import { ActionButton } from "../../components/StockUi";
import { toast } from "../../components/Toaster";

const time = (iso: string) => new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/**
 * Orders sent from the customer screen. Opening one puts it on the bill; nothing moves
 * (stock, money) until the bill is saved. Cancelling keeps the order, marked cancelled.
 */
export function OrdersModal({ orders, hasBill, onOpen, onClose }: { orders: OrderView[]; hasBill: boolean; onOpen: (o: OrderView) => void; onClose: () => void }) {
  return (
    <Modal title="Customer orders" onClose={onClose} wide>
      {!orders.length ? (
        <p className="note m-0">No orders waiting. Orders that customers send from the customer screen show up here.</p>
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0">
          {orders.map((o) => (
            <li key={o.id} className="grid gap-2.5 rounded-2xl border border-line p-4" aria-label={`Order ${o.number}`}>
              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <b className="text-[16px]">Order {o.number}</b>
                <span>{o.customer}</span>
                <span className="text-[13px] text-muted">sent {time(o.createdAt)}</span>
                <b className="ml-auto">{formatRs(o.total)}</b>
              </div>
              <ul className="m-0 grid list-none gap-0.5 p-0 text-[14px]">
                {o.lines.map((l) => (
                  <li key={l.productId} className="flex justify-between gap-3">
                    <span>
                      {l.qty} × {l.name} <span className="text-muted">{l.unit}</span>
                    </span>
                    <span className="text-muted">{formatRs(l.qty * l.unitPrice)}</span>
                  </li>
                ))}
              </ul>
              {o.note ? <p className="m-0 text-[13px]">Note: {o.note}</p> : null}
              <div className="flex flex-wrap justify-end gap-2">
                <ActionButton label="Cancel order" confirm="Cancel this order?" run={() => window.api.orders.cancel(o.id)} />
                {hasBill ? (
                  <ActionButton className="btn btn-primary" label="Put on the bill" confirm="Replace the bill on screen?" run={async () => (onOpen(o), null)} />
                ) : (
                  <button type="button" className="btn btn-primary" onClick={() => onOpen(o)}>
                    Put on the bill
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/**
 * Opens the customer screen for one customer: it shows that customer's prices, and orders
 * are saved for them. With a second display it opens full screen there.
 */
export function CustomerScreenModal({ customers, current, state, onClose }: { customers: CustomerOption[]; current: string | null; state: CustomerScreenState; onClose: () => void }) {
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
              {c.isWalkIn ? "" : c.type === "hospital" ? " (hospital)" : " (pharmacy)"}
            </option>
          ))}
        </select>
      </label>
      {state.open ? <p className="note mb-0">The customer screen is open now. Switching starts a new order on it.</p> : null}
    </Modal>
  );
}
