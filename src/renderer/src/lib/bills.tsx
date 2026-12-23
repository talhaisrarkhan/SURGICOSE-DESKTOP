import type { NavigateFunction } from "react-router";
import type { BillDetail, LatestBill } from "@shared/api";
import { formatRs, paisaToInput, parseRupees } from "@shared/money";
import { ask, act } from "../components/Dialogs";
import { toast } from "../components/Toaster";
import { clearCart, EMPTY_CART, getCart, setCart, type Cart } from "./cart";

/** Puts the bill on screen on hold. True when it was saved. */
export async function holdCart(): Promise<boolean> {
  const cart = getCart();
  const lines = cart.lines.map((l) => ({ productId: l.productId, qty: l.qty, unitPrice: Math.max(0, parseRupees(l.price || "0") ?? 0) }));
  if (!lines.length) return true;
  return act(
    async () => {
      const r = await window.api.orders.hold({ customerId: cart.customerId, orderId: cart.orderId, cart: JSON.stringify(cart), lines });
      clearCart();
      return r;
    },
    { onUndo: () => setCart(cart) },
  );
}

/** Opens a saved bill on New sale to change it. A bill already being made can be put on hold first. */
export async function editBill(id: string, nav: NavigateFunction): Promise<void> {
  const cart = getCart();
  if (cart.lines.length && !cart.edit) {
    return ask({
      title: "You have an unsaved bill",
      text: "Put it on hold and edit this one?",
      yes: "Hold it and edit",
      danger: false,
      run: async () => {
        if (!(await holdCart())) throw new Error("The bill could not be put on hold");
      },
      done: () => void editBill(id, nav),
    });
  }
  try {
    const s = await window.api.sales.forEdit(id);
    setCart({
      ...EMPTY_CART,
      customerId: s.customerId,
      discount: s.discount ? paisaToInput(s.discount) : "",
      method: s.method,
      advance: s.method === "credit" && s.advance ? paisaToInput(s.advance) : "",
      note: s.note,
      edit: { id: s.id, invoiceNo: s.invoiceNo, date: s.date },
      lines: s.lines.map((l) => ({ key: crypto.randomUUID(), productId: l.productId, qty: l.qty, price: paisaToInput(l.unitPrice), priceEdited: true, batchId: l.batchId, soft: true })),
    });
    nav("/sale");
  } catch (e) {
    toast((e as Error).message, true);
  }
}

export function deleteBill(b: Pick<LatestBill, "id" | "invoiceNo" | "customer" | "total" | "method">, done?: () => void) {
  ask({
    title: `Delete bill ${b.invoiceNo}?`,
    text: `${b.customer}, ${formatRs(b.total)}. The items go back to stock${b.method === "credit" ? " and the customer no longer owes this amount" : ""}. You can put it back from Deleted items.`,
    run: () => window.api.sales.remove(b.id),
    done: () => {
      if (getCart().edit?.id === b.id) clearCart();
      done?.();
    },
  });
}

/** A new bill with the same items, prices and customer. */
export function copyBill(s: BillDetail, nav: NavigateFunction) {
  const put = () => {
    const by = new Map<string, Cart["lines"][number]>();
    for (const l of s.lines) {
      const key = `${l.productId}|${l.unitPrice}`;
      const has = by.get(key);
      if (has) has.qty += l.qty;
      else by.set(key, { key: crypto.randomUUID(), productId: l.productId, qty: l.qty, price: paisaToInput(l.unitPrice), priceEdited: true, batchId: null });
    }
    setCart({ ...EMPTY_CART, customerId: s.customer.id, method: s.paymentMethod, lines: [...by.values()] });
    nav("/sale");
  };
  if (!getCart().lines.length) return put();
  ask({
    title: "You have an unsaved bill",
    text: "Put it on hold and start this copy?",
    yes: "Hold it and copy",
    danger: false,
    run: async () => {
      if (!(await holdCart())) throw new Error("The bill could not be put on hold");
    },
    done: put,
  });
}
