import { describe, expect, it } from "vitest";
import { billRows, breakdowns, customerRows, dailySeries, itemRows, periodOf, summarize, whatToDo, whatsappReport, type ReportInput, type SoldLine } from "@shared/report";

const base: Omit<SoldLine, "qty" | "unitPrice" | "unitCost" | "lineDiscount" | "lineTax" | "productId" | "product"> = {
  saleId: "s1",
  invoiceNo: "SSS-1001",
  date: "2026-12-10",
  customerId: "c1",
  customer: "City Hospital",
  customerType: "hospital",
  location: "Abbottabad",
  method: "credit",
  unit: "pc",
  category: "Injection & IV",
};

/** One bill: 10 syringes at Rs 20 (cost Rs 12) and 2 drips at Rs 150 (cost Rs 100), Rs 50 discount, 18% tax. */
function input(): ReportInput {
  // subtotal 200 + 300 = 500; discount 50 split 20/30; net 180/270; tax 18% of 450 = 81, split 32.40/48.60
  return {
    lines: [
      { ...base, productId: "p1", product: "Syringe 5cc", qty: 10, unitPrice: 2000, unitCost: 1200, lineDiscount: 2000, lineTax: 3240 },
      { ...base, productId: "p2", product: "Drip set", qty: 2, unitPrice: 15000, unitCost: 10000, lineDiscount: 3000, lineTax: 4860 },
    ],
    returns: [
      // 1 drip set back: refund before tax = 270 / 2 = 135
      { ...base, productId: "p2", product: "Drip set", qty: 1, unitCost: 10000, refundNet: 13500, returnDate: "2026-12-11", damaged: false },
    ],
    sales: [{ saleId: "s1", invoiceNo: "SSS-1001", date: "2026-12-10", customer: "City Hospital", total: 53100, paidAtSale: 10000, method: "credit" }],
    expenses: [{ date: "2026-12-11", title: "Tea", amount: 2500, method: "cash" }],
    paymentsIn: [{ date: "2026-12-11", customer: "City Hospital", amount: 20000, taxDeducted: 1000, method: "cash", note: "" }],
    paymentsOut: [],
    refunds: [],
    supplierRefunds: [],
    lost: [],
  };
}

describe("report profit", () => {
  it("Sold for excludes tax and takes off discounts and returns; Bought for takes off returned cost", () => {
    const s = summarize(input());
    expect(s.soldFor).toBe(18000 + 27000 - 13500); // 315
    expect(s.boughtFor).toBe(12000 + 20000 - 10000); // 220
    expect(s.expenses).toBe(2500);
    expect(s.profit).toBe(31500 - 22000 - 2500); // 70
    expect(s.moneyReceived).toBe(10000 + 20000); // tax deducted is not cash
    expect(s.collected).toBe(21000);
    expect(s.newCredit).toBe(43100);
  });

  it("items, customers and bills agree with the summary", () => {
    const r = input();
    const items = itemRows(r);
    expect(items.map((i) => [i.product, i.qty, i.soldFor, i.boughtFor, i.profit])).toEqual([
      ["Syringe 5cc", 10, 18000, 12000, 6000],
      ["Drip set", 1, 13500, 10000, 3500],
    ]);
    const s = summarize(r);
    expect(items.reduce((x, i) => x + i.profit, 0)).toBe(s.soldFor - s.boughtFor);
    expect(customerRows(r)[0]).toMatchObject({ customer: "City Hospital", bills: 1, soldFor: 31500, profit: 9500 });
    expect(billRows(r)[0]).toMatchObject({ invoiceNo: "SSS-1001", amount: 53100, soldFor: 31500, profit: 9500, credit: 43100 });
  });

  it("flags lines sold below cost", () => {
    const r = input();
    r.lines[0] = { ...r.lines[0], unitPrice: 1100, lineDiscount: 0 };
    expect(itemRows(r).find((i) => i.product === "Syringe 5cc")?.belowCost).toBe(true);
  });

  it("breakdowns and daily series count returns on the day they happen", () => {
    const r = input();
    expect(breakdowns(r).who).toEqual([{ label: "Hospitals", value: 31500 }]);
    expect(breakdowns(r).how).toEqual([{ label: "Credit", value: 31500 }]);
    const days = dailySeries(r, "2026-12-09", "2026-12-11");
    expect(days.map((d) => d.value)).toEqual([0, 45000, -13500]);
    expect(days[1].byMethod).toEqual({ cash: 0, jazzcash: 0, bank: 0, credit: 45000 });
    for (const d of days) expect(Object.values(d.byMethod).reduce((a, b) => a + b, 0)).toBe(d.value);
  });
});

describe("periods", () => {
  it("never go past today; previous period is the same length just before", () => {
    expect(periodOf("30", "2026-12-13", "2026-12-13")).toEqual({
      now: { kind: "30", from: "2026-11-14", to: "2026-12-13", days: 30 },
      prev: { kind: "30", from: "2026-10-15", to: "2026-11-13", days: 30 },
    });
    expect(periodOf("daily", "2027-01-05", "2026-12-13").now).toEqual({ kind: "daily", from: "2026-12-13", to: "2026-12-13", days: 1 });
  });
});

describe("what to do", () => {
  const s = summarize(input());
  it("loss first, then the rest; at most three", () => {
    const advice = whatToDo({
      now: { ...s, profit: -100 },
      prev: { ...s, soldFor: s.soldFor * 2 },
      prevText: "the 7 days before",
      items: itemRows(input()),
      customers: customerRows(input()),
      latePayer: { id: "c1", name: "City Hospital", pastDue: 5000 },
      hotLow: [],
      expired: 0,
      expiring: 0,
    });
    expect(advice).toHaveLength(3);
    expect(advice[0].title).toBe("You spent more than you earned");
    expect(advice[1].title).toBe("Collect from City Hospital");
    expect(advice[2].title).toMatch(/^Sales are down 50%/);
  });
});

describe("WhatsApp text", () => {
  it("has the four profit lines and the credit lines", () => {
    const r = input();
    const text = whatsappReport({ business: "Shop", period: "7 days", s: summarize(r), items: itemRows(r), creditGiven: 43100, creditBack: 21000, creditToCollect: 43100 });
    expect(text).toContain("Sold for: Rs 315");
    expect(text).toContain("Bought for: Rs 220");
    expect(text).toContain("Expenses: Rs 25");
    expect(text).toContain("Profit: Rs 70");
    expect(text).toContain("Owed to you now: Rs 431");
  });
});
