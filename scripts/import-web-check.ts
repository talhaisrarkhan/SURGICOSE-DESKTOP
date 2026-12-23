/** Sums used by import-web.ts on the web rows and on the new file, to prove they agree. */
type Row = Record<string, string | number | null | undefined>;
type Get = (table: string) => Row[];
const n = (v: unknown) => Number(v ?? 0);
const live = (rows: Row[]) => rows.filter((r) => !r["deleted_at"] && !r["voided_at"]);

/** Every price, every bill, and what each customer and wholesaler owes. */
export function moneyTotals(get: Get) {
  const [sales, returns, payments] = [live(get("sales")), live(get("returns")), live(get("payments"))];
  const orders = new Map(live(get("purchase_orders")).map((o) => [o["id"], o]));
  const lines = get("purchase_lines").filter((l) => orders.get(l["purchase_order_id"])?.["status"] === "received");
  const sum = (rows: Row[], f: (r: Row) => number) => rows.reduce((s, r) => s + f(r), 0);
  const by = (rows: Row[], k: string, id: unknown) => rows.filter((r) => r[k] === id);
  const sorted = (rows: string[]) => rows.sort();
  return {
    prices: sorted(get("products").map((p) => [p["sku"], p["name"], n(p["cost_price"]), n(p["hospital_price"]), n(p["pharmacy_price"])].join("|"))),
    bills: sorted(sales.map((s) => [s["invoice_no"], s["date"], n(s["subtotal"]), n(s["discount"]), n(s["tax"]), n(s["total"]), n(s["paid_at_sale"]), s["payment_method"]].join("|"))),
    billLines: sum(get("sale_lines"), (l) => n(l["qty"]) * n(l["unit_price"])),
    billCost: sum(get("sale_lines"), (l) => n(l["qty"]) * n(l["unit_cost"])),
    returned: sum(returns, (r) => n(r["total"])),
    expenses: sum(live(get("expenses")), (e) => n(e["amount"])),
    customers: sorted(
      get("customers").map((c) =>
        [c["name"], n(c["opening_balance"]) + sum(by(sales, "customer_id", c["id"]), (s) => n(s["total"]) - n(s["paid_at_sale"])) - sum(by(payments, "customer_id", c["id"]), (p) => n(p["amount"]) + n(p["tax_deducted"])) - sum(by(returns, "customer_id", c["id"]), (r) => n(r["total"]) - n(r["cash_refund"]))].join("|"),
      ),
    ),
    wholesalers: sorted(
      get("suppliers").map((w) =>
        [w["name"], n(w["opening_balance"]) + sum(lines.filter((l) => orders.get(l["purchase_order_id"])?.["supplier_id"] === w["id"]), (l) => n(l["qty_received"]) * n(l["rate"])) - sum(by(payments, "supplier_id", w["id"]), (p) => n(p["amount"])) + sum(by(live(get("supplier_refunds")), "supplier_id", w["id"]), (p) => n(p["amount"])) - sum(by(live(get("supplier_returns")), "supplier_id", w["id"]), (r) => n(r["total"]))].join("|"),
      ),
    ),
  };
}

export const stockTotals = (get: Get) => get("batches").map((b) => [b["id"], b["product_id"], b["batch_no"], b["expiry_date"] ?? "", n(b["qty_on_hand"]), n(b["cost"]), b["status"]].join("|")).sort();
