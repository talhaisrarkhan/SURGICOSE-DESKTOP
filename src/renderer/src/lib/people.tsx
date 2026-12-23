import type { CustomerRow, ExpenseRow, MoneyEntry, SupplierCard } from "@shared/api";
import { formatDate } from "@shared/dates";
import { formatRs } from "@shared/money";
import { ask } from "../components/Dialogs";
import { getCart, setCart } from "./cart";

/** Deleting people and money, with the same question wherever it is asked. */

export function deleteCustomer(c: Pick<CustomerRow, "id" | "name" | "balance">, done?: () => void) {
  ask({
    title: `Delete ${c.name}?`,
    text: (
      <>
        {c.balance > 0 ? <b>They still owe you {formatRs(c.balance)}. It will no longer show in what customers owe. </b> : null}
        Old bills keep the name. You can put the customer back from Deleted items.
      </>
    ),
    run: () => window.api.customers.remove(c.id),
    done: () => {
      if (getCart().customerId === c.id) setCart((x) => ({ ...x, customerId: null }));
      done?.();
    },
  });
}

export function deleteSupplier(s: Pick<SupplierCard, "id" | "name" | "owed">, done?: () => void) {
  ask({
    title: `Delete ${s.name}?`,
    text: (
      <>
        {s.owed > 0 ? <b>You still owe them {formatRs(s.owed)}. It will no longer show in what you owe. </b> : null}
        Old purchases keep the name. You can put the wholesaler back from Deleted items.
      </>
    ),
    run: () => window.api.purchases.deleteSupplier(s.id),
    done,
  });
}

export const deletePayment = (p: Pick<MoneyEntry, "id" | "amount" | "date">) =>
  ask({
    title: "Delete this payment?",
    text: `${formatRs(p.amount)}, ${formatDate(p.date)}. The balance goes back to what it was before it.`,
    run: () => window.api.money.remove(p.id),
  });

export const deleteExpense = (e: ExpenseRow) => ask({ title: `Delete ${e.title}?`, text: `${formatRs(e.amount)}, ${formatDate(e.date)}.`, run: () => window.api.expenses.remove(e.id) });
