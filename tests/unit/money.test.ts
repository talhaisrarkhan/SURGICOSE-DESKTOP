import { describe, expect, it } from "vitest";
import { allocate, formatRs, formatRsShort, markupToWholeRupee, paisaToInput, parseRupees, percentOf, rupeesToPaisa } from "@shared/money";

describe("parseRupees", () => {
  it.each([
    ["0", 0],
    ["12", 1200],
    ["1,250", 125000],
    ["20.5", 2050],
    ["20.05", 2005],
    ["Rs 99.99", 9999],
    [".5", 50],
    ["-600", -60000],
    [" 7 ", 700],
  ])("%s → %d paisa", (s, p) => expect(parseRupees(s)).toBe(p));

  it.each(["", "abc", "1.234", "1e3", "12-3", "."])("rejects %j", (s) => expect(parseRupees(s)).toBeNull());

  it("never loses paisa to floating point", () => {
    expect(parseRupees("0.29")).toBe(29);
    expect(parseRupees("1158040.07")).toBe(115804007);
    expect(rupeesToPaisa(20.5)).toBe(2050);
    expect(rupeesToPaisa(0.1 + 0.2)).toBe(30);
  });
});

describe("formatRs", () => {
  it("formats whole rupees without decimals", () => {
    expect(formatRs(1234500)).toBe("Rs 12,345");
    expect(formatRs(0)).toBe("Rs 0");
  });
  it("shows paisa only when present", () => {
    expect(formatRs(2050)).toBe("Rs 20.50");
    expect(formatRs(116154000)).toBe("Rs 1,161,540");
  });
  it("puts the minus sign first", () => expect(formatRs(-60000)).toBe("-Rs 600"));
  it("refuses fractional paisa", () => expect(() => formatRs(10.5)).toThrow());
  it("short form", () => {
    expect(formatRsShort(116154000)).toBe("Rs 1.16M");
    expect(formatRsShort(25012300)).toBe("Rs 250k");
    expect(formatRsShort(1234567)).toBe("Rs 12,346");
  });
});

describe("paisaToInput round-trips", () => {
  it.each([0, 100, 2050, 2005, 2010, 125000, -60000])("%d", (p) => expect(parseRupees(paisaToInput(p))).toBe(p));
});

describe("markup and percentages", () => {
  it("cost + 15% rounded to whole rupees", () => {
    expect(markupToWholeRupee(4500, 15)).toBe(5200); // 51.75 → 52
    expect(markupToWholeRupee(2050, 15)).toBe(2400); // 23.575 → 24
    expect(markupToWholeRupee(380000, 15)).toBe(437000);
  });
  it("18% tax in basis points", () => {
    expect(percentOf(100000, 1800)).toBe(18000);
    expect(percentOf(333, 1800)).toBe(60); // 59.94 → 60
  });
});

describe("allocate", () => {
  it("always sums exactly to the total", () => {
    const parts = allocate(1000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(parts).toEqual([334, 333, 333]);
  });
  it("is proportional", () => expect(allocate(600, [5000, 1000])).toEqual([500, 100]));
  it("handles zero weights", () => expect(allocate(50, [0, 0])).toEqual([50, 0]));
});
