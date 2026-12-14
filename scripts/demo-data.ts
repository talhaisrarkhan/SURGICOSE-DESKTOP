/**
 * FAKE demo data for `pnpm seed:demo` and the Playwright suite (brief §7): customers,
 * dated batches, expenses and 60 days of bills, payments and returns, on top of the
 * normal first-run seed. Lives in scripts/, so it never ships in the installer.
 *
 * Everything goes through the real services (FEFO, stock moves, invoice numbers, audit),
 * so demo data follows the same rules as real bills. The random numbers are seeded:
 * every demo database is the same for the same "today".
 */
import { and, eq, like, sql } from "drizzle-orm";
import type { Db } from "../src/main/db/client";
import * as t from "../src/main/db/schema";
import { audit } from "../src/main/services/audit";
import { createCustomer, receivePayment } from "../src/main/services/customers";
import { createExpense } from "../src/main/services/reports";
import { createReturn, createSale } from "../src/main/services/sales";
import { moveStock } from "../src/main/services/stock-moves";
import { addDays, type IsoDay } from "../src/shared/dates";
import { UserError } from "../src/shared/errors";
import { priceFor } from "../src/shared/sale";

export const DEMO_CUSTOMERS: [string, "hospital" | "pharmacy", string, string][] = [
  ["Ayub Teaching Hospital (Demo)", "hospital", "Mandian, Abbottabad", "0300-1111001"],
  ["Women and Children Hospital (Demo)", "hospital", "Mansehra Road, Abbottabad", "0300-1111002"],
  ["Frontier Medical College Clinic (Demo)", "hospital", "Supply Bazar, Abbottabad", "0300-1111003"],
  ["Al Shifa Pharmacy (Demo)", "pharmacy", "Jinnahabad, Abbottabad", "0300-1111004"],
  ["Care Medicos (Demo)", "pharmacy", "Main Bazar, Abbottabad", "0300-1111005"],
  ["Havelian Medical Store (Demo)", "pharmacy", "Havelian", "0300-1111006"],
  ["Nathia Gali Dispensary (Demo)", "pharmacy", "Nathia Gali", "0300-1111007"],
];

/** True when this database was made by loadDemo (so it may be replaced). */
export const isDemo = (db: Db) => !!db.select({ id: t.auditLog.id }).from(t.auditLog).where(eq(t.auditLog.action, "demo.seed")).get();

/** A small seeded random generator. */
function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadDemo(db: Db, today: IsoDay) {
  if (isDemo(db)) throw new Error("Demo data is already loaded.");
  const rand = rng(20261213);
  const pick = <T>(xs: T[]) => xs[Math.floor(rand() * xs.length)]!;
  const first = addDays(today, -60);

  db.transaction((tx) => {
    // The demo business "started" when its 60 days of bills begin; stock arrived that day.
    tx.update(t.settings).set({ startDate: first }).where(eq(t.settings.id, 1)).run();
    tx.update(t.purchaseOrders).set({ date: first, receivedDate: first }).run();
    for (const [name, type, location, phone] of DEMO_CUSTOMERS) createCustomer(tx, { name, type, location, phone, whatsapp: phone, email: "" });

    // Some products get real batch numbers and expiry dates, so expiry lists have content.
    const sample = tx.select().from(t.products).where(eq(t.products.hasExpiry, true)).orderBy(t.products.sku).limit(12).all();
    const sup = tx.select().from(t.suppliers).limit(1).get();
    const offsets = [-10, 20, 45, 80, 200, 400];
    sample.forEach((p, i) => {
      const exp = addDays(today, offsets[i % offsets.length]!);
      const b = tx
        .insert(t.batches)
        .values({ productId: p.id, batchNo: `DEMO${1000 + i}`, mfgDate: addDays(exp, -730), expiryDate: exp, qtyOnHand: 0, cost: p.costPrice, supplierId: sup?.id ?? null })
        .returning({ id: t.batches.id })
        .get();
      moveStock(tx, { batchId: b.id, qty: 20 + i * 5, reason: "opening", note: "demo stock" });
    });

    createExpense(tx, { date: addDays(today, -20), title: "Shop rent", amount: 4_500_000, method: "bank" }, today);
    createExpense(tx, { date: addDays(today, -6), title: "Van fuel", amount: 600_000, method: "cash" }, today);
    createExpense(tx, { date: addDays(today, -1), title: "Tea and snacks", amount: 45_000, method: "cash" }, today);
    audit(tx, { action: "demo.seed", entity: "settings", entityId: "1", after: { today } });
  });

  const customers = db.select().from(t.customers).all();
  const walkIn = customers.find((c) => c.isWalkIn)!;
  const named = customers.filter((c) => !c.isWalkIn);
  // Leave the dated demo batches alone, so expiry lists keep their examples.
  const products = db
    .select({ id: t.products.id, hospitalPrice: t.products.hospitalPrice, pharmacyPrice: t.products.pharmacyPrice })
    .from(t.products)
    .where(
      and(
        sql`${t.products.deletedAt} is null`,
        sql`not exists (select 1 from batches b where b.product_id = ${t.products.id} and b.batch_no like 'DEMO%')`,
        sql`(select coalesce(sum(b.qty_on_hand), 0) from batches b where b.product_id = ${t.products.id} and b.status = 'ok') >= 40`,
      ),
    )
    .all();

  let bills = 0;
  let payments = 0;
  let returns = 0;
  for (let d = 60; d >= 1; d--) {
    const date = addDays(today, -d);
    const n = 2 + Math.floor(rand() * 5);
    for (let i = 0; i < n; i++) {
      const c = rand() < 0.35 ? walkIn : pick(named);
      const method = c.isWalkIn ? (rand() < 0.8 ? "cash" : "jazzcash") : rand() < 0.55 ? "credit" : pick(["cash", "bank", "jazzcash"] as const);
      const lines = new Map<string, { productId: string; qty: number; unitPrice: number; batchId: null }>();
      const k = 1 + Math.floor(rand() * 4);
      for (let j = 0; j < k; j++) {
        const p = pick(products);
        const qty = 1 + Math.floor(rand() * (c.type === "hospital" ? 8 : 4));
        lines.set(p.id, { productId: p.id, qty, unitPrice: priceFor(p, c.type), batchId: null });
      }
      const sub = [...lines.values()].reduce((s, l) => s + l.qty * l.unitPrice, 0);
      const discount = rand() < 0.2 ? Math.floor((sub * 0.03) / 100) * 100 : 0;
      const advance = method === "credit" && rand() < 0.2 ? Math.floor(sub / 400) * 100 : 0;
      try {
        const sale = db.transaction((tx) => createSale(tx, { customerId: c.id, lines: [...lines.values()], discount, method, advance, note: "" }, date));
        bills++;
        // Now and then an item comes back the next day.
        if (rand() < 0.04) {
          db.transaction((tx) => {
            const line = tx.select().from(t.saleLines).where(eq(t.saleLines.saleId, sale.id)).limit(1).get()!;
            createReturn(tx, { saleId: sale.id, lines: [{ saleLineId: line.id, qty: 1, damaged: returns % 4 === 3 }], refundMethod: "cash", note: "demo return" }, addDays(date, 1));
          });
          returns++;
        }
      } catch (e) {
        if (!(e instanceof UserError)) throw e; // out of stock: skip this bill
      }
    }
    // Every few days a credit customer pays part of what they owe.
    if (d % 4 === 0) {
      const c = pick(named);
      const owed = Number(
        db.get<{ owed: number }>(sql`
          select (coalesce((select sum(total - paid_at_sale) from sales where customer_id = ${c.id}), 0)
            - coalesce((select sum(amount + tax_deducted) from payments where customer_id = ${c.id}), 0)
            - coalesce((select sum(total - cash_refund) from returns where customer_id = ${c.id}), 0)) as owed`).owed,
      );
      const amount = Math.floor((owed * 0.6) / 100) * 100;
      if (amount > 0) {
        const tax = c.type === "hospital" ? Math.floor((amount * 0.045) / 100) * 100 : 0;
        db.transaction((tx) => receivePayment(tx, { customerId: c.id, amount: amount - tax, taxDeducted: tax, method: rand() < 0.5 ? "bank" : "cash", date, note: "demo" }, today));
        payments++;
      }
    }
  }
  const dated = db.select({ id: t.batches.id }).from(t.batches).where(like(t.batches.batchNo, "DEMO%")).all().length;
  return { customers: DEMO_CUSTOMERS.length, datedBatches: dated, expenses: 3, bills, payments, returns };
}
