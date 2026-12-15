import { describe, expect, it } from "vitest";
import { saveWarranty, settingsView } from "@main/services/settings";
import { WarrantyInput } from "@shared/schemas";
import { DEFAULT_WARRANTY_NOTES, warrantyNotes, warrantyStatement } from "@shared/warranty";
import { seededDb } from "./helpers";

describe("warranty on bills", () => {
  it("prints nothing until a person is set, and starts with the standard notes", async () => {
    const { db } = await seededDb();
    const v = settingsView(db);
    expect(v.warrantyName).toBe("");
    expect(v.warrantyNotes).toBe(DEFAULT_WARRANTY_NOTES);
    expect(warrantyStatement({ name: v.warrantyName, fatherName: "", cnic: "" }, { name: v.businessName, address: v.address })).toBe("");
  });

  it("saves the person and builds the statement with the shop's name and address", async () => {
    const { db } = await seededDb();
    const r = saveWarranty(db, WarrantyInput.parse({ warrantyName: " Ali Khan ", warrantyFather: "Aslam", warrantyCnic: "12345-1234567-1", warrantyNotes: "First\n\n  Second  \n" }));
    expect(r.changed).toBe(true);
    expect(saveWarranty(db, WarrantyInput.parse({ warrantyName: "Ali Khan", warrantyFather: "Aslam", warrantyCnic: "12345-1234567-1", warrantyNotes: "First\nSecond" })).changed).toBe(false);
    const v = settingsView(db);
    expect(v.warrantyNotes).toBe("First\nSecond");
    expect(warrantyNotes(v.warrantyNotes)).toEqual(["First", "Second"]);
    const text = warrantyStatement({ name: v.warrantyName, fatherName: v.warrantyFather, cnic: v.warrantyCnic }, { name: "Test Shop", address: "Main Road" });
    expect(text).toContain("I, Ali Khan S/O Aslam (CNIC 12345-1234567-1), a resident of Pakistan carrying on business at Main Road under the name of Test Shop");
    expect(text).toContain("section 23 of the Drugs Act 1976");
  });

  it("refuses a CNIC that is not in the 12345-1234567-1 form", () => {
    expect(WarrantyInput.safeParse({ warrantyName: "A", warrantyFather: "", warrantyCnic: "1234512345671", warrantyNotes: "" }).success).toBe(false);
    expect(WarrantyInput.safeParse({ warrantyName: "A", warrantyFather: "", warrantyCnic: "", warrantyNotes: "" }).success).toBe(true);
  });
});
