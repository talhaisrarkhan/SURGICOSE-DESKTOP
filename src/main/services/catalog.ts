/**
 * What customers may see: the price list and the customer screen. Both show ONLY the price
 * a customer pays (hospital price for hospitals; pharmacy price for pharmacies and walk-in
 * customers, §5). Cost, the other customer type's price and stock counts never leave here.
 *
 * Customer orders: placed on the customer screen, they move no stock and no money. Staff
 * open one on New sale; saving that bill marks the order billed (in the bill's transaction).
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { CatalogItem, CustomerType, KioskData, OrderView, PriceListView } from "@shared/api";
import type { IsoDay } from "@shared/dates";
import { UserError } from "@shared/errors";
import { priceFor } from "@shared/sale";
import type { HoldInput, KioskOrderInput } from "@shared/schemas";
import { isSellable, type BatchLite } from "@shared/stock";
import type { DbOrTx, Tx } from "../db/client";
import * as t from "../db/schema";

/** How many units of each product can be sold today (ok status, not expired, in stock). */
function sellableStock(db: DbOrTx, today: IsoDay): Map<string, number> {
  const batches: BatchLite[] = db
    .select()
    .from(t.batches)
    .where(and(eq(t.batches.status, "ok"), sql`${t.batches.qtyOnHand} > 0`))
    .all();
  const m = new Map<string, number>();
  for (const b of batches) if (isSellable(b, today)) m.set(b.productId, (m.get(b.productId) ?? 0) + b.qtyOnHand);
  return m;
}

/** Every live product at the price this customer type pays, with sellable stock (kept in main). */
function items(db: DbOrTx, type: CustomerType, today: IsoDay): (CatalogItem & { stock: number })[] {
  const stock = sellableStock(db, today);
  return db
    .select({
      id: t.products.id,
      name: t.products.name,
      sku: t.products.sku,
      unit: t.products.unit,
      categoryId: t.products.categoryId,
      category: sql<string>`coalesce(${t.categories.name}, '')`,
      hospitalPrice: t.products.hospitalPrice,
      pharmacyPrice: t.products.pharmacyPrice,
      imageVersion: t.products.imageVersion,
      hasPhoto: sql<number>`exists(select 1 from product_images pi where pi.product_id = "products"."id")`,
    })
    .from(t.products)
    .leftJoin(t.categories, eq(t.categories.id, t.products.categoryId))
    .where(isNull(t.products.deletedAt))
    .orderBy(sql`lower(${t.products.name})`)
    .all()
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      unit: p.unit,
      categoryId: p.categoryId,
      category: p.category,
      price: priceFor(p, type),
      inStock: (stock.get(p.id) ?? 0) > 0,
      imageVersion: p.imageVersion,
      hasPhoto: !!p.hasPhoto,
      stock: stock.get(p.id) ?? 0,
    }));
}

const categoriesOf = (db: DbOrTx) =>
  db.select({ id: t.categories.id, name: t.categories.name }).from(t.categories).where(isNull(t.categories.deletedAt)).orderBy(asc(t.categories.sortOrder), asc(t.categories.name)).all();

const business = (db: DbOrTx) => db.select({ name: t.settings.businessName, address: t.settings.address, phone: t.settings.phone }).from(t.settings).get()!;

/** The price list screen: one customer type's prices, nothing else. */
export function priceList(db: DbOrTx, type: "hospital" | "pharmacy", today: IsoDay): PriceListView {
  return {
    today,
    type,
    business: business(db),
    categories: categoriesOf(db),
    // Drop the stock count: the list says only whether an item is in stock.
    items: items(db, type, today).map(({ stock: _stock, ...i }) => i),
  };
}

/* ------------------------------------------------------- customer screen */

/** What the customer screen shows for the customer staff chose (walk-in if none). */
export function kioskData(db: DbOrTx, customerId: string | null, today: IsoDay): KioskData {
  const c = kioskCustomer(db, customerId);
  const s = db.select({ taxOn: t.settings.salesTaxEnabled, taxBp: t.settings.salesTaxRateBp }).from(t.settings).get()!;
  return {
    business: business(db),
    customer: { name: c.name, isWalkIn: c.isWalkIn },
    categories: categoriesOf(db),
    // Out-of-stock items are left off; `max` caps the quantity without showing the count.
    items: items(db, c.type, today)
      .filter((i) => i.stock > 0)
      .map(({ stock, ...i }) => ({ ...i, max: stock })),
    taxBp: s.taxOn ? s.taxBp : null,
  };
}

function kioskCustomer(db: DbOrTx, customerId: string | null) {
  const c = customerId ? db.select().from(t.customers).where(and(eq(t.customers.id, customerId), isNull(t.customers.deletedAt))).get() : undefined;
  return c ?? db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).get()!;
}

/** Saves an order from the customer screen. Prices come from here, never from the screen. */
export function createOrder(tx: Tx, customerId: string | null, v: KioskOrderInput, today: IsoDay) {
  const c = kioskCustomer(tx, customerId);
  if (c.isWalkIn && !v.name) throw new UserError("Write your name, so we can call you", "name");
  const ids = [...new Set(v.lines.map((l) => l.productId))];
  if (ids.length !== v.lines.length) throw new UserError("The same item is listed twice");
  const all = new Map(items(tx, c.type, today).map((i) => [i.id, i]));
  for (const l of v.lines) {
    const p = all.get(l.productId);
    if (!p || !p.inStock) throw new UserError(`${p?.name ?? "An item"} is no longer available. Remove it and send the order again.`);
    if (l.qty > p.stock) throw new UserError(`${p.name}: we have only ${p.stock} ${p.unit}. Lower the quantity.`);
  }
  const number = (tx.select({ n: sql<number>`coalesce(max(${t.customerOrders.number}), 0)` }).from(t.customerOrders).get()?.n ?? 0) + 1;
  const order = tx
    .insert(t.customerOrders)
    .values({ number, customerId: c.id, name: c.isWalkIn ? v.name : "", note: v.note })
    .returning()
    .get();
  for (const l of v.lines) tx.insert(t.customerOrderLines).values({ orderId: order.id, productId: l.productId, qty: l.qty, unitPrice: all.get(l.productId)!.price }).run();
  return { number, message: `Order ${number} sent` };
}

/** Puts the bill staff are making on hold: it waits with the customer orders, exactly as it was. */
export function holdBill(tx: Tx, v: HoldInput) {
  const c = kioskCustomer(tx, v.customerId);
  const number = (tx.select({ n: sql<number>`coalesce(max(${t.customerOrders.number}), 0)` }).from(t.customerOrders).get()?.n ?? 0) + 1;
  const order = tx.insert(t.customerOrders).values({ number, customerId: c.id, source: "hold", cart: v.cart }).returning().get();
  for (const l of v.lines) tx.insert(t.customerOrderLines).values({ orderId: order.id, productId: l.productId, qty: l.qty, unitPrice: l.unitPrice }).run();
  // A held order from the customer screen lives on in this one.
  if (v.orderId) tx.update(t.customerOrders).set({ status: "cancelled" }).where(and(eq(t.customerOrders.id, v.orderId), eq(t.customerOrders.status, "waiting"))).run();
  return { id: order.id, message: "Bill put on hold" };
}

/** Orders waiting for staff, oldest first, with their lines. */
export function waitingOrders(db: DbOrTx): OrderView[] {
  const orders = db
    .select({ o: t.customerOrders, customer: t.customers.name, isWalkIn: t.customers.isWalkIn })
    .from(t.customerOrders)
    .innerJoin(t.customers, eq(t.customers.id, t.customerOrders.customerId))
    .where(eq(t.customerOrders.status, "waiting"))
    .orderBy(asc(t.customerOrders.number))
    .all();
  if (!orders.length) return [];
  const lines = db
    .select({ orderId: t.customerOrderLines.orderId, productId: t.customerOrderLines.productId, qty: t.customerOrderLines.qty, unitPrice: t.customerOrderLines.unitPrice, name: t.products.name, unit: t.products.unit })
    .from(t.customerOrderLines)
    .innerJoin(t.products, eq(t.products.id, t.customerOrderLines.productId))
    .where(
      inArray(
        t.customerOrderLines.orderId,
        orders.map((o) => o.o.id),
      ),
    )
    .orderBy(sql`"customer_order_lines"."rowid"`)
    .all();
  return orders.map(({ o, customer, isWalkIn }) => {
    const ls = lines.filter((l) => l.orderId === o.id).map(({ orderId: _o, ...l }) => l);
    return {
      id: o.id,
      number: o.number,
      createdAt: o.createdAt,
      customerId: o.customerId,
      customer: isWalkIn && o.name ? `${o.name} (walk-in)` : customer,
      note: o.note,
      source: o.source,
      cart: o.cart,
      lines: ls,
      total: ls.reduce((s, l) => s + l.qty * l.unitPrice, 0),
    };
  });
}

export function cancelOrder(tx: Tx, id: string) {
  const o = tx.select().from(t.customerOrders).where(eq(t.customerOrders.id, id)).get();
  if (!o) throw new UserError("Order not found");
  if (o.status !== "waiting") throw new UserError(o.status === "billed" ? "This order is already billed" : "This order is already cancelled");
  tx.update(t.customerOrders).set({ status: "cancelled" }).where(eq(t.customerOrders.id, id)).run();
  return { message: "Order deleted" };
}

/** Called inside createSale's transaction: the bill came from this order. */
export function markBilled(tx: Tx, orderId: string, saleId: string) {
  const o = tx.select().from(t.customerOrders).where(eq(t.customerOrders.id, orderId)).get();
  if (!o) throw new UserError("The order for this bill was not found");
  if (o.status !== "waiting") throw new UserError(`Order ${o.number} is already ${o.status === "billed" ? "billed" : "cancelled"}. Clear the bill and start again.`);
  tx.update(t.customerOrders).set({ status: "billed", saleId }).where(eq(t.customerOrders.id, orderId)).run();
}

/** How many orders are waiting (the badge on New sale). */
export const waitingCount = (db: DbOrTx) => db.select({ n: sql<number>`count(*)` }).from(t.customerOrders).where(eq(t.customerOrders.status, "waiting")).get()?.n ?? 0;
