import { useSyncExternalStore } from "react";
import type { SaleMethod } from "@shared/api";

/**
 * The bill being rung up on New sale. It lives outside the screen, so leaving New sale to
 * check stock and coming back keeps the bill. Other parts of the app ask `hasOpenBill()`
 * (for example before offering to restart for an update).
 */
export type CartLine = { key: string; productId: string; qty: number; price: string; priceEdited: boolean; batchId: string | null };
/** orderId: the customer order this bill was opened from (marked billed when the bill saves). */
export type Cart = { customerId: string | null; lines: CartLine[]; discount: string; method: SaleMethod; advance: string; orderId: string | null };

const EMPTY: Cart = { customerId: null, lines: [], discount: "", method: "cash", advance: "", orderId: null };
let cart: Cart = EMPTY;
const subs = new Set<() => void>();

export const getCart = () => cart;
export function setCart(next: Cart | ((c: Cart) => Cart)) {
  cart = typeof next === "function" ? next(cart) : next;
  subs.forEach((f) => f());
}
export const clearCart = () => setCart(EMPTY);
export const hasOpenBill = () => cart.lines.length > 0;

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};
export const useCart = () => useSyncExternalStore(subscribe, getCart);
