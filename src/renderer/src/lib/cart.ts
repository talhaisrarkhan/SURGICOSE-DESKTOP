import { useSyncExternalStore } from "react";
import type { SaleMethod } from "@shared/api";

/**
 * The bill being rung up on New sale. It lives outside the screen, so leaving New sale to
 * check stock and coming back keeps the bill. Other parts of the app ask `hasOpenBill()`
 * (for example before offering to restart for an update).
 */
export type CartLine = {
  key: string;
  productId: string;
  qty: number;
  price: string;
  priceEdited: boolean;
  batchId: string | null;
  /** The batch came from the saved bill, not from a choice made now: more units may come from other batches. */
  soft?: boolean;
};
export type Cart = {
  customerId: string | null;
  lines: CartLine[];
  discount: string;
  method: SaleMethod;
  advance: string;
  note: string;
  /** The waiting order or held bill this came from (done when the bill saves). */
  orderId: string | null;
  /** A saved bill being changed. */
  edit: { id: string; invoiceNo: string; date: string } | null;
};

export const EMPTY_CART: Cart = { customerId: null, lines: [], discount: "", method: "cash", advance: "", note: "", orderId: null, edit: null };
let cart: Cart = EMPTY_CART;
const subs = new Set<() => void>();

export const getCart = () => cart;
export function setCart(next: Cart | ((c: Cart) => Cart)) {
  cart = typeof next === "function" ? next(cart) : next;
  subs.forEach((f) => f());
}
export const clearCart = () => setCart(EMPTY_CART);
export const hasOpenBill = () => cart.lines.length > 0;

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const useCart = () => useSyncExternalStore(subscribe, getCart);
