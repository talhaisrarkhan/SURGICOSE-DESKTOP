import { describe, expect, it } from "vitest";
import { daysOfStock, expiryState, isSellable, lifeLeftPct, sellableFefo, summarizeProduct, unitOptions, type BatchLite } from "@shared/stock";

const T = "2026-12-13";
let n = 0;
const b = (o: Partial<BatchLite>): BatchLite => ({
  id: `b${++n}`,
  productId: "p1",
  batchNo: `B${n}`,
  mfgDate: null,
  expiryDate: null,
  qtyOnHand: 10,
  cost: 100,
  status: "ok",
  createdAt: new Date(2026, 0, n),
  ...o,
});

describe("isSellable", () => {
  it("blocks expired (expiry today counts as expired), stopped, written off and empty batches", () => {
    expect(isSellable(b({ expiryDate: "2026-12-14" }), T)).toBe(true);
    expect(isSellable(b({ expiryDate: T }), T)).toBe(false);
    expect(isSellable(b({ status: "stopped" }), T)).toBe(false);
    expect(isSellable(b({ status: "written_off" }), T)).toBe(false);
    expect(isSellable(b({ qtyOnHand: 0 }), T)).toBe(false);
    expect(isSellable(b({}), T)).toBe(true);
  });
});

describe("FEFO order", () => {
  it("earliest expiry first, no-expiry last, skips unsellable", () => {
    const none = b({ batchNo: "NONE" });
    const late = b({ batchNo: "LATE", expiryDate: "2028-01-01" });
    const soon = b({ batchNo: "SOON", expiryDate: "2027-01-01" });
    const dead = b({ batchNo: "DEAD", expiryDate: "2026-12-01" });
    const stop = b({ batchNo: "STOP", expiryDate: "2026-12-20", status: "stopped" });
    expect(sellableFefo([none, late, dead, soon, stop], T).map((x) => x.batchNo)).toEqual(["SOON", "LATE", "NONE"]);
  });
  it("ties go to the older batch", () => {
    const a = b({ batchNo: "OLD", createdAt: new Date(2026, 0, 1) });
    const c = b({ batchNo: "NEW", createdAt: new Date(2026, 5, 1) });
    expect(sellableFefo([c, a], T).map((x) => x.batchNo)).toEqual(["OLD", "NEW"]);
  });
});

describe("expiry state and life left", () => {
  it("classifies", () => {
    expect(expiryState(null, T)).toBe("none");
    expect(expiryState(T, T)).toBe("expired");
    expect(expiryState("2027-03-13", T)).toBe("expiring"); // 90 days
    expect(expiryState("2027-03-14", T)).toBe("later");
  });
  it("life left %", () => {
    expect(lifeLeftPct({ mfgDate: "2026-12-03", expiryDate: "2026-12-23" }, T)).toBe(50);
    expect(lifeLeftPct({ mfgDate: null, expiryDate: "2026-12-23" }, T)).toBeNull();
    expect(lifeLeftPct({ mfgDate: "2025-01-01", expiryDate: "2026-01-01" }, T)).toBe(0);
  });
});

describe("summarizeProduct", () => {
  it("counts only sellable stock and labels batches", () => {
    const s = summarizeProduct(
      [b({ batchNo: "A", qtyOnHand: 5, expiryDate: "2027-06-01" }), b({ batchNo: "B", qtyOnHand: 7 }), b({ batchNo: "C", qtyOnHand: 99, status: "stopped" })],
      T,
    );
    expect(s.inStock).toBe(12);
    expect(s.batchLabel).toBe("2 batches");
    expect(s.nextExpiry?.batchNo).toBe("A");
  });
  it("one batch shows its number, none shows a dash", () => {
    expect(summarizeProduct([b({ batchNo: "Not recorded" })], T).batchLabel).toBe("Not recorded");
    expect(summarizeProduct([], T).batchLabel).toBe("-");
  });
});

it("days of stock", () => {
  expect(daysOfStock(100, 300)).toBe(10);
  expect(daysOfStock(5, 0)).toBeNull();
});

it("unit options: standard, then custom in use, then Other", () => {
  const o = unitOptions(["pc", "box of 50", "pkt"]);
  expect(o[0][0]).toBe("pc");
  expect(o.at(-2)).toEqual(["box of 50", "box of 50"]);
  expect(o.at(-1)?.[1]).toBe("Other (type it)");
});
