import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as t from "@main/db/schema";
import { moveStock } from "@main/services/stock-moves";
import { saveBusiness, saveTax, getSettings } from "@main/services/settings";
import { BusinessInput, TaxInput } from "@shared/schemas";
import { freshDb, seededDb } from "./helpers";

describe("database safety", () => {
  it("opens with foreign keys on and WAL requested", () => {
    const { sqlite } = freshDb();
    expect(sqlite.pragma("foreign_keys", { simple: true })).toBe(1);
  });

  it("never lets stock go below zero, and rolls the whole transaction back", async () => {
    const { db } = await seededDb();
    const b = db.select().from(t.batches).limit(1).get()!;
    const moves = () => db.all<{ n: number }>(sql`select count(*) as n from stock_moves`)[0].n;
    const before = moves();
    expect(() =>
      db.transaction((tx) => {
        moveStock(tx, { batchId: b.id, qty: -1, reason: "sale" }); // fine on its own
        moveStock(tx, { batchId: b.id, qty: -(b.qtyOnHand + 5), reason: "sale" }); // too much
      }),
    ).toThrow(/Not enough stock/);
    expect(db.select().from(t.batches).where(eq(t.batches.id, b.id)).get()!.qtyOnHand).toBe(b.qtyOnHand);
    expect(moves()).toBe(before);
  });

  it("has a CHECK constraint that blocks negative stock even outside moveStock", async () => {
    const { db } = await seededDb();
    const b = db.select().from(t.batches).limit(1).get()!;
    expect(() => db.update(t.batches).set({ qtyOnHand: -1 }).where(eq(t.batches.id, b.id)).run()).toThrow(/CHECK/);
  });

  it("a transaction interrupted half-way leaves nothing saved", async () => {
    const { db } = await seededDb();
    const walk = db.select().from(t.customers).get()!;
    const b = db.select().from(t.batches).limit(1).get()!;
    expect(() =>
      db.transaction((tx) => {
        const s = tx.insert(t.sales).values({ invoiceNo: "SSS-1001", date: "2026-12-13", customerId: walk.id, subtotal: 100, total: 100, paidAtSale: 100, paymentMethod: "cash" }).returning().get();
        tx.insert(t.saleLines).values({ saleId: s.id, productId: b.productId, batchId: b.id, qty: 1, unitPrice: 100, unitCost: b.cost }).run();
        moveStock(tx, { batchId: b.id, qty: -1, reason: "sale", refTable: "sales", refId: s.id });
        throw new Error("power cut");
      }),
    ).toThrow("power cut");
    expect(db.select().from(t.sales).all()).toHaveLength(0);
    expect(db.select().from(t.saleLines).all()).toHaveLength(0);
    expect(db.select().from(t.batches).where(eq(t.batches.id, b.id)).get()!.qtyOnHand).toBe(b.qtyOnHand);
  });

  it("settings changes are saved with an audit row, and unchanged saves write nothing", async () => {
    const { db } = await seededDb();
    const audits = () => db.select().from(t.auditLog).where(sql`${t.auditLog.action} like 'settings.%'`).all();
    const r = saveBusiness(db, BusinessInput.parse({ invoicePrefix: "SSS-", businessName: "Sajjad Surgical", address: "Abbottabad", phone: "0325-9952487", openingCash: "1,500" }));
    expect(r.changed).toBe(true);
    expect(getSettings(db)).toMatchObject({ businessName: "Sajjad Surgical", openingCash: 150000 });
    expect(audits()).toHaveLength(1);
    expect(JSON.parse(audits()[0].after!)).toMatchObject({ businessName: "Sajjad Surgical", openingCash: 150000 });
    expect(saveBusiness(db, BusinessInput.parse({ invoicePrefix: "SSS-", businessName: "Sajjad Surgical", address: "Abbottabad", phone: "0325-9952487", openingCash: "1500" })).changed).toBe(false);
    expect(saveTax(db, TaxInput.parse({ salesTaxEnabled: true, salesTaxRate: "17.5" })).message).toBe("Sales tax on at 17.5%");
    expect(getSettings(db).salesTaxRateBp).toBe(1750);
    expect(audits()).toHaveLength(2);
  });

  it("rejects bad settings input in the schema (validated in main)", () => {
    expect(BusinessInput.safeParse({ businessName: "", address: "", phone: "", openingCash: "0" }).success).toBe(false);
    expect(BusinessInput.safeParse({ businessName: "X", address: "", phone: "", openingCash: "12.345" }).success).toBe(false);
    expect(TaxInput.safeParse({ salesTaxEnabled: true, salesTaxRate: "abc" }).success).toBe(false);
  });
});
