import { describe, expect, it } from "vitest";
import { reminderText, whatsappLink } from "@shared/whatsapp";

describe("whatsappLink", () => {
  it("turns a local number into 92…", () => expect(whatsappLink("0300-1234567")).toBe("https://wa.me/923001234567"));
  it("keeps an international number", () => expect(whatsappLink("+92 300 1234567")).toBe("https://wa.me/923001234567"));
  it("drops a 00 prefix", () => expect(whatsappLink("0092 300 1234567")).toBe("https://wa.me/923001234567"));
  it("is null for empty or short input", () => {
    expect(whatsappLink("")).toBeNull();
    expect(whatsappLink("12345")).toBeNull();
  });
});

describe("reminderText", () => {
  it("mentions past due only when there is some", () => {
    expect(reminderText({ customer: "A", business: "B", balance: 1_234_500, pastDue: 0 })).toBe(
      "Hello A,\nYour balance with B is Rs 12,345. Please arrange the payment. Thank you.",
    );
    expect(reminderText({ customer: "A", business: "B", balance: 1_234_500, pastDue: 50_000 })).toContain(", of which Rs 500 is past due.");
  });
});
