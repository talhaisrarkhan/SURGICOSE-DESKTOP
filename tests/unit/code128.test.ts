import { describe, expect, it } from "vitest";
import { canEncode128, CODE128_PATTERNS, code128Values, code128Widths } from "@shared/code128";

describe("Code 128 B", () => {
  it("every symbol is 11 modules wide (stop is 13) and starts with a bar", () => {
    CODE128_PATTERNS.forEach((p, i) => {
      const sum = [...p].reduce((s, d) => s + Number(d), 0);
      expect(sum).toBe(i === 106 ? 13 : 11);
    });
    expect(new Set(CODE128_PATTERNS).size).toBe(107);
  });

  it("computes the mod-103 checksum", () => {
    // Start B 104; P=48 J=42 J=42 1=17 2=18 3=19 C=35 → (104+48+84+126+68+90+114+245) % 103 = 55
    expect(code128Values("PJJ123C")).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106]);
  });

  it("width list has bars and spaces alternating, odd length", () => {
    const w = code128Widths("P034/SF2299");
    expect(w.length % 2).toBe(1);
    expect(w.reduce((s, x) => s + x, 0)).toBe(11 * (11 + 2) + 13);
  });

  it("refuses characters outside code set B", () => {
    expect(canEncode128("ok/123")).toBe(true);
    expect(canEncode128("é")).toBe(false);
    expect(canEncode128("")).toBe(false);
    expect(() => code128Values("\n")).toThrow();
  });
});
