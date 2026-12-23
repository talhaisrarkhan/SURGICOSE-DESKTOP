import type { BatchLite } from "../../src/shared/stock";
import type { BillDetail, PosData } from "../../src/shared/api";
import { expect, test } from "./fixture";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

test("a cash sale by scanning SKU/BATCH, then printing the bill", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  // A demo batch with a real number and an expiry still ahead.
  const b = pos.batches.find((x) => x.batchNo.startsWith("DEMO") && x.status === "ok" && x.qtyOnHand > 2 && (x.expiryDate ?? "9") > today()) as BatchLite;
  const p = pos.products.find((x) => x.id === b.productId)!;

  await app.go("sale");
  const search = app.page.getByPlaceholder("Search a product or scan its label (F2)");
  await search.fill(`${p.sku}/${b.batchNo}`);
  await search.press("Enter");
  const line = app.page.getByRole("list", { name: "Bill lines" }).getByRole("listitem");
  await expect(line).toHaveCount(1);
  await expect(line).toContainText(p.name);

  await app.page.keyboard.press("Control+s");
  await expect(app.page).toHaveURL(/#\/bills\//);
  const id = app.page.url().split("/bills/")[1]!.split("?")[0]!;
  const bill = await app.api<BillDetail>("sales.bill", id);
  expect(bill.paymentMethod).toBe("cash");
  expect(bill.customer.isWalkIn).toBe(true);
  expect(bill.lines).toHaveLength(1);
  expect(bill.lines[0]!.batchNo).toBe(b.batchNo); // the scanned batch, not FEFO's pick
  expect(bill.lines[0]!.unitPrice).toBe(p.pharmacyPrice);
  await expect(app.page.getByText(bill.invoiceNo).first()).toBeVisible();

  await app.page.getByRole("button", { name: "Print", exact: true }).click();
  await expect.poll(() => app.printed()).toBe(1);
});

test("a credit sale to a hospital uses the hospital price", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const hospital = pos.customers.find((c) => c.type === "hospital" && !c.isWalkIn)!;
  const stocked = new Set(pos.batches.filter((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate).map((x) => x.productId));
  const p = pos.products.find((x) => stocked.has(x.id) && x.hospitalPrice !== x.pharmacyPrice) ?? pos.products.find((x) => stocked.has(x.id))!;

  await app.go("sale");
  await app.page.getByLabel("Customer", { exact: true }).selectOption(hospital.id);
  await app.page.getByPlaceholder("Search a product or scan its label (F2)").fill(p.sku);
  await app.page.getByRole("button", { name: new RegExp(`^${p.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`) }).first().click();
  await expect(app.page.getByLabel(`Price of ${p.name}`)).toHaveValue(String(p.hospitalPrice / 100));
  await app.page.getByRole("button", { name: "Credit", exact: true }).click();
  await app.page.getByRole("button", { name: /^Save bill/ }).click();
  await expect(app.page).toHaveURL(/#\/bills\//);

  const id = app.page.url().split("/bills/")[1]!.split("?")[0]!;
  const bill = await app.api<BillDetail>("sales.bill", id);
  expect(bill.customer.id).toBe(hospital.id);
  expect(bill.paymentMethod).toBe("credit");
  expect(bill.paidAtSale).toBe(0);
  expect(bill.lines[0]!.unitPrice).toBe(p.hospitalPrice);
});

test("a customer return puts stock back in the same batch", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const sale = await app.api<{ id: string }>("sales.create", {
    customerId: pos.customers.find((c) => c.isWalkIn)!.id,
    lines: [{ productId: p.id, qty: "3", unitPrice: String(p.pharmacyPrice / 100), batchId: b.id }],
    discount: "",
    method: "cash",
    advance: "",
    note: "",
  });
  const qtyNow = async () => (await app.api<PosData>("sales.pos")).batches.find((x) => x.id === b.id)!.qtyOnHand;
  expect(await qtyNow()).toBe(b.qtyOnHand - 3);

  await app.go(`bills/${sale.id}`);
  await app.page.getByRole("button", { name: "Return items" }).click();
  await app.page.getByLabel(`Return quantity of ${p.name}`).fill("2");
  await app.page.getByRole("button", { name: "Save return" }).click();
  await expect.poll(qtyNow).toBe(b.qtyOnHand - 1);
  const bill = await app.api<BillDetail>("sales.bill", sale.id);
  expect(bill.lines[0]!.returned).toBe(2);
});
