import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import * as t from "@main/db/schema";
import type { Db } from "@main/db/client";
import * as cus from "@main/services/customers";
import * as sal from "@main/services/sales";
import { moveStock } from "@main/services/stock-moves";
import { CustomerInput, CustomerPaymentInput, EditCustomerInput, ReturnInput, SaleInput } from "@shared/schemas";
import { addDays } from "@shared/dates";
import { seededDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
const run = <T>(db: Db, fn: (tx: Tx) => T) => db.transaction(fn);

function stock(db: Db, qty = 1000) {
  const cat = db.select().from(t.categories).get()!;
  const p = db
    .insert(t.products)
    .values({ sku: "CUS-1", name: "Gauze", categoryId: cat.id, unit: "pc", costPrice: 5000, hospitalPrice: 10000, pharmacyPrice: 9000, minStock: 0, hasExpiry: false })
    .returning()
    .get().id;
  run(db, (tx) => {
    const b = tx.insert(t.batches).values({ productId: p, batchNo: "G1", expiryDate: null, qtyOnHand: 0, cost: 5000 }).returning().get();
    moveStock(tx, { batchId: b.id, qty, reason: "opening" });
  });
  return p;
}
function customer(db: Db, name: string, type: "hospital" | "pharmacy" = "hospital", openingBalance = "0") {
  return run(db, (tx) => cus.createCustomer(tx, CustomerInput.parse({ name, type, location: "Abbottabad", phone: "0300-1234567", whatsapp: "", email: "", openingBalance }))).id;
}
/** A credit sale of `rupees` (qty × Rs 100) dated `daysAgo` before TODAY. */
function creditSale(db: Db, customerId: string, productId: string, qty: number, daysAgo: number, advance = "") {
  const input = SaleInput.parse({ customerId, lines: [{ productId, qty: String(qty), unitPrice: "100", batchId: null }], discount: "", method: "credit", advance, note: "" });
  return run(db, (tx) => sal.createSale(tx, input, addDays(TODAY, -daysAgo)));
}
function pay(db: Db, customerId: string, amount: string, taxDeducted = "", date = TODAY) {
  return run(db, (tx) => cus.receivePayment(tx, CustomerPaymentInput.parse({ customerId, amount, taxDeducted, method: "cash", date, note: "" }), TODAY));
}
const row = (db: Db, id: string) => cus.customerList(db, TODAY).find((c) => c.id === id)!;
const walkIn = (db: Db) => db.select().from(t.customers).where(eq(t.customers.isWalkIn, true)).get()!.id;

describe("customer balance", () => {
  it("is opening + (sale total − advance) − (payments + tax deducted) − (returns − cash refund)", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const c = customer(db, "City Hospital", "hospital", "1000");
    const s = creditSale(db, c, p, 20, 0, "500"); // Rs 2,000 bill, Rs 500 advance
    pay(db, c, "300", "50");
    const line = db.select().from(t.saleLines).where(eq(t.saleLines.saleId, s.id)).get()!;
    run(db, (tx) => sal.createReturn(tx, ReturnInput.parse({ saleId: s.id, lines: [{ saleLineId: line.id, qty: "2" }], refundMethod: "cash", note: "" }), TODAY));
    // 1000 + (2000 − 500) − (300 + 50) − 200 = 1950
    expect(cus.customerBalance(db, c)).toBe(195000);
    expect(row(db, c).balance).toBe(195000);
    const st = cus.customerStatement(db, c);
    expect(st.at(-1)!.balance).toBe(195000);
    expect(st[0]).toMatchObject({ date: null, entry: "Opening balance", bill: 100000 });
  });

  it("past due is unpaid bills older than 30 days; payments clear the oldest first", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const c = customer(db, "Ayub Pharmacy", "pharmacy");
    const old = creditSale(db, c, p, 10, 70); // Rs 1,000, over 60 days
    creditSale(db, c, p, 5, 45); // Rs 500, 31–60 days
    creditSale(db, c, p, 3, 5); // Rs 300, 0–30 days
    let r = row(db, c);
    expect(r).toMatchObject({ balance: 180000, pastDue: 150000, ageing: { over60: 100000, d31to60: 50000, d0to30: 30000 } });
    expect(r.oldest).toMatchObject({ saleId: old.id, unpaid: 100000 });
    pay(db, c, "1200"); // clears the 70-day bill and 200 of the 45-day bill
    r = row(db, c);
    expect(r).toMatchObject({ balance: 60000, pastDue: 30000, ageing: { over60: 0, d31to60: 30000, d0to30: 30000 } });
    expect(r.oldest!.unpaid).toBe(30000);
  });

  it("a positive opening balance is the oldest item; a negative one is credit in their favour", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const owes = customer(db, "Old Debt Clinic", "pharmacy", "800");
    creditSale(db, owes, p, 2, 1);
    expect(row(db, owes)).toMatchObject({ balance: 100000, pastDue: 80000, ageing: { over60: 80000, d0to30: 20000 } });
    expect(row(db, owes).oldest).toMatchObject({ saleId: null, invoiceNo: "Opening balance" });

    const credit = customer(db, "Prepaid Store", "pharmacy", "-500");
    creditSale(db, credit, p, 3, 40);
    expect(row(db, credit)).toMatchObject({ balance: -20000, pastDue: 0 });
  });
});

describe("receiving a payment", () => {
  it("can't exceed the balance, can't be in the future, and tax deducted is for hospitals only", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const h = customer(db, "DHQ Hospital", "hospital");
    const ph = customer(db, "Shifa Pharmacy", "pharmacy");
    creditSale(db, h, p, 10, 3);
    creditSale(db, ph, p, 10, 3);
    expect(() => pay(db, h, "900", "101")).toThrow(/more than they owe/);
    expect(() => pay(db, ph, "100", "10")).toThrow(/Only hospitals/);
    expect(() => pay(db, h, "100", "", addDays(TODAY, 1))).toThrow(/future/);
    expect(() => pay(db, walkIn(db), "100")).toThrow(/Walk-in/);
    expect(() => pay(db, h, "0")).toThrow(/amount/);
    const r = pay(db, h, "900", "100");
    expect(r.balanceAfter).toBe(0);
    expect(r.message).toMatch(/Fully paid/);
    const p1 = db.select().from(t.payments).where(eq(t.payments.id, r.id)).get()!;
    expect(p1).toMatchObject({ direction: "in", amount: 90000, taxDeducted: 10000 });
    expect(() => pay(db, h, "1")).toThrow(/don't owe/);
  });

  it("writes an audit row", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const c = customer(db, "Audit Pharmacy", "pharmacy");
    creditSale(db, c, p, 1, 0);
    const r = pay(db, c, "50");
    expect(db.select().from(t.auditLog).where(eq(t.auditLog.entityId, r.id)).get()?.action).toBe("payment.receive");
  });
});

describe("customer records", () => {
  it("editing keeps the opening balance when the form doesn't send one", async () => {
    const { db } = await seededDb();
    const c = customer(db, "Keep Opening", "pharmacy", "700");
    run(db, (tx) => cus.updateCustomer(tx, c, EditCustomerInput.parse({ id: c, name: "Keep Opening Two", type: "hospital", location: "Mansehra", phone: "", whatsapp: "", email: "" })));
    const r = db.select().from(t.customers).where(eq(t.customers.id, c)).get()!;
    expect(r).toMatchObject({ name: "Keep Opening Two", type: "hospital", openingBalance: 70000 });
  });

  it("refuses duplicate names and changes to the walk-in customer", async () => {
    const { db } = await seededDb();
    customer(db, "Same Name");
    expect(() => customer(db, "same name")).toThrow(/already exists/);
    const w = walkIn(db);
    expect(() => run(db, (tx) => cus.updateCustomer(tx, w, CustomerInput.parse({ name: "X", type: "pharmacy", location: "", phone: "", whatsapp: "", email: "" })))).toThrow(/walk-in/);
    expect(() => run(db, (tx) => cus.deleteCustomer(tx, w))).toThrow(/walk-in/);
  });

  it("deletes softly and only at a zero balance; bills stay", async () => {
    const { db } = await seededDb();
    const p = stock(db);
    const c = customer(db, "Closing Down", "pharmacy");
    const s = creditSale(db, c, p, 2, 0);
    expect(() => run(db, (tx) => cus.deleteCustomer(tx, c))).toThrow(/still owes/);
    pay(db, c, "200");
    run(db, (tx) => cus.deleteCustomer(tx, c));
    expect(db.select().from(t.customers).where(eq(t.customers.id, c)).get()!.deletedAt).not.toBeNull();
    expect(cus.customerList(db, TODAY).some((x) => x.id === c)).toBe(false);
    expect(sal.saleDetail(db, s.id)?.customer.name).toBe("Closing Down");
  });

  it("rejects a bad email and accepts an empty one", () => {
    const base = { name: "E", type: "pharmacy", location: "", phone: "", whatsapp: "" };
    expect(CustomerInput.safeParse({ ...base, email: "not-an-email" }).success).toBe(false);
    expect(CustomerInput.safeParse({ ...base, email: "" }).success).toBe(true);
  });
});
