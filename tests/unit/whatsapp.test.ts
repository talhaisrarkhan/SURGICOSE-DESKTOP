import { describe, expect, it } from "vitest";
import { formatDate } from "@shared/dates";
import { billText, reminderText, whatsappLink } from "@shared/whatsapp";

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

describe("billText", () => {
  it("lists the lines, totals, how it was paid and the balance", () => {
    const t = billText(
      { businessName: "Sajjad Surgical Supply" },
      {
        invoiceNo: "SSS-1001",
        date: "2026-12-13",
        tax: 0,
        subtotal: 30000,
        discount: 1000,
        total: 29000,
        paidAtSale: 5000,
        paymentMethod: "credit",
        returnedTotal: 0,
        balance: 24000,
        customer: { name: "City Hospital" },
        lines: [{ name: "Gauze", qty: 3, unitPrice: 10000 }],
      },
      formatDate,
    );
    expect(t).toBe(
      "*Sajjad Surgical Supply*\nBill SSS-1001, 13 Dec 2026\nFor: City Hospital\n\nGauze x 3 @ Rs 100 = Rs 300\n\nSubtotal: Rs 300\nDiscount: -Rs 10\n*Total: Rs 290*\nOn credit, advance paid Rs 50\nYour balance today: Rs 240\n\nThank you for your business.",
    );
  });
});
