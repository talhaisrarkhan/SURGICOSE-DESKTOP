import { describe, expect, it } from "vitest";
import { billTotals, parseScan, pickBatches, priceFor, refundShare } from "@shared/sale";
import type { BatchLite } from "@shared/stock";

const T = "2026-12-13";
const b = (id: string, qty: number, expiry: string | null, status: BatchLite["status"] = "ok", created = 0): BatchLite => ({
  id,
  productId: "p",
  batchNo: id.toUpperCase(),
  mfgDate: null,
  expiryDate: expiry,
  qtyOnHand: qty,
  cost: 100,
  status,
  createdAt: new Date(created),
});

describe("pickBatches (FEFO)", () => {
  it("takes the earliest expiry first and splits across batches", () => {
    const r = pickBatches([b("late", 10, "2028-01-01"), b("none", 50, null), b("soon", 3, "2027-01-01")], 8, T);
    expect(r.picks.map((p) => [p.batch.id, p.qty])).toEqual([
      ["soon", 3],
      ["late", 5],
    ]);
    expect(r.short).toBe(0);
  });

  it("skips expired (expiry today counts), stopped and written-off batches", () => {
    const r = pickBatches([b("today", 5, T), b("past", 5, "2026-01-01"), b("stop", 5, "2027-01-01", "stopped"), b("wo", 5, "2027-01-01", "written_off"), b("ok", 2, null)], 5, T);
    expect(r.picks.map((p) => p.batch.id)).toEqual(["ok"]);
    expect(r.short).toBe(3);
  });

  it("batches without expiry go last, oldest first", () => {
    const r = pickBatches([b("n2", 5, null, "ok", 2000), b("n1", 5, null, "ok", 1000), b("e", 1, "2030-01-01")], 7, T);
    expect(r.picks.map((p) => [p.batch.id, p.qty])).toEqual([
      ["e", 1],
      ["n1", 5],
      ["n2", 1],
    ]);
  });

  it("a pinned line only uses its batch", () => {
    const r = pickBatches([b("soon", 9, "2027-01-01"), b("pin", 2, "2029-01-01")], 3, T, { pinnedBatchId: "pin" });
    expect(r.picks.map((p) => [p.batch.id, p.qty])).toEqual([["pin", 2]]);
    expect(r.short).toBe(1);
  });

  it("units taken by earlier lines of the same bill are not sold twice", () => {
    const taken = new Map<string, number>();
    pickBatches([b("a", 4, "2027-01-01")], 3, T, { taken, pinnedBatchId: "a" });
    const r = pickBatches([b("a", 4, "2027-01-01"), b("z", 4, null)], 3, T, { taken });
    expect(r.picks.map((p) => [p.batch.id, p.qty])).toEqual([
      ["a", 1],
      ["z", 2],
    ]);
  });
});

describe("billTotals", () => {
  it("spreads the discount and tax over lines, summing exactly", () => {
    const t = billTotals([10000, 20000, 333], 1001, 1800);
    expect(t.subtotal).toBe(30333);
    expect(t.lineDiscounts.reduce((a, c) => a + c, 0)).toBe(1001);
    expect(t.tax).toBe(Math.round((30333 - 1001) * 0.18));
    expect(t.lineTaxes.reduce((a, c) => a + c, 0)).toBe(t.tax);
    expect(t.total).toBe(30333 - 1001 + t.tax);
  });

  it("no tax when off; discount can't exceed the subtotal", () => {
    expect(billTotals([500], 0, null)).toMatchObject({ tax: 0, total: 500 });
    expect(() => billTotals([500], 501, null)).toThrow();
  });
});

describe("refundShare", () => {
  it("returning all units in steps refunds exactly the line value", () => {
    const value = 1000; // e.g. 3 units with a discount share
    const parts = [refundShare(value, 3, 0, 1), refundShare(value, 3, 1, 1), refundShare(value, 3, 2, 1)];
    expect(parts.reduce((a, c) => a + c, 0)).toBe(1000);
    expect(refundShare(value, 3, 0, 3)).toBe(1000);
  });
  it("refuses more than was sold", () => {
    expect(() => refundShare(1000, 3, 2, 2)).toThrow();
  });
});

describe("prices and scans", () => {
  it("hospital price for hospitals, pharmacy price for pharmacies and walk-in", () => {
    const p = { hospitalPrice: 900, pharmacyPrice: 800 };
    expect(priceFor(p, "hospital")).toBe(900);
    expect(priceFor(p, "pharmacy")).toBe(800);
    expect(priceFor(p, "walkin")).toBe(800);
  });
  it("parses SKU/BATCHNO labels", () => {
    expect(parseScan("P017/AB-12")).toEqual({ sku: "P017", batchNo: "AB-12" });
    expect(parseScan("P017")).toBeNull();
    expect(parseScan("/x")).toBeNull();
  });
});
