import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { BillDetail, BinItem, CustomerRow, ExpenseRow, InventoryView, OrderView, PosData, PurchasesView } from "../../src/shared/api";
import { formatRs } from "../../src/shared/money";
import { expect, test, type App } from "./fixture";

const stockOf = async (app: App, productId: string) => (await app.api<InventoryView>("inventory.list")).rows.find((r) => r.id === productId)!.inStock;

/** A saved bill of 3 of one product, paid in cash. */
async function sell(app: App) {
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 9 && !x.expiryDate)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const before = await stockOf(app, p.id);
  const s = await app.api<{ id: string; invoiceNo: string }>("sales.create", {
    customerId: pos.customers.find((c) => c.isWalkIn)!.id,
    lines: [{ productId: p.id, qty: "3", unitPrice: String(p.pharmacyPrice / 100), batchId: b.id }],
    discount: "",
    method: "cash",
    advance: "",
    note: "",
  });
  return { p, before, ...s };
}

test("edit a saved bill, then undo it; delete it and put it back", async ({ app }) => {
  const { page } = app;
  const { p, before, id, invoiceNo } = await sell(app);
  await app.go(`bills/${id}`);
  await page.getByRole("button", { name: "Edit bill" }).click();
  await expect(page.getByRole("heading", { name: `Edit bill ${invoiceNo}` })).toBeVisible();
  await page.getByLabel(`Quantity of ${p.name}`).fill("5");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page).toHaveURL(new RegExp(`bills/${id}`));
  await expect.poll(() => stockOf(app, p.id)).toBe(before - 5);
  expect((await app.api<BillDetail>("sales.bill", id)).invoiceNo).toBe(invoiceNo);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => stockOf(app, p.id)).toBe(before - 3);

  await app.go(`bills/${id}`);
  await page.getByRole("button", { name: "Delete bill" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(/#\/bills$/);
  await expect.poll(() => stockOf(app, p.id)).toBe(before);

  await app.go("deleted");
  await page.getByRole("row", { name: new RegExp(invoiceNo) }).getByRole("button", { name: "Put back" }).click();
  await expect.poll(() => stockOf(app, p.id)).toBe(before - 3);
  expect(await app.api<BinItem[]>("bin.list")).toHaveLength(0);
});

test("hold a bill, bring it back, and give credit to a new person", async ({ app }) => {
  const { page } = app;
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 9 && !x.expiryDate)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  await app.go("sale");
  await page.getByPlaceholder("Search a product or scan its label (F2)").fill(p.sku);
  await page.keyboard.press("Enter");
  await page.getByLabel(`Quantity of ${p.name}`).fill("2");
  await page.getByRole("button", { name: "Hold" }).click();
  await expect(page.getByText("Start the bill")).toBeVisible();
  const [held] = await app.api<OrderView[]>("orders.waiting");
  expect(held).toMatchObject({ source: "hold" });

  await page.getByTestId("orders-btn").click();
  await page.getByRole("button", { name: "Put on the bill" }).click();
  await expect(page.getByLabel(`Quantity of ${p.name}`)).toHaveValue("2");
  await page.getByRole("button", { name: "Credit", exact: true }).click();
  const who = page.getByRole("dialog", { name: "Who is taking credit?" });
  await who.getByLabel("Name").fill("Neighbour Bilal");
  await who.getByRole("button", { name: "Use credit" }).click();
  await expect(who).toHaveCount(0);
  await page.getByRole("button", { name: "Save bill" }).click();
  await expect(page).toHaveURL(/#\/bills\/./);
  const c = (await app.api<CustomerRow[]>("customers.list")).find((x) => x.name === "Neighbour Bilal")!;
  expect(c).toMatchObject({ type: "person", balance: 2 * p.pharmacyPrice });
  expect(await app.api<OrderView[]>("orders.waiting")).toHaveLength(0);

  // Collect it from the customer's page.
  await app.go(`customers/${c.id}`);
  await expect(page.getByTestId("party-balance")).toHaveText(formatRs(c.balance));
  await page.getByRole("button", { name: "Receive payment" }).click();
  await page.getByRole("dialog").getByLabel("Amount (Rs)").fill(String(c.balance / 100));
  await page.getByRole("dialog").getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByTestId("party-balance")).toHaveText("Rs 0");
});

test("change many prices at once: only the typed ones change", async ({ app }) => {
  const { page } = app;
  const before = (await app.api<InventoryView>("inventory.list")).rows;
  const [a, b] = before;
  await app.go("inventory");
  await page.getByRole("button", { name: "Edit prices" }).click();
  await page.getByLabel(`Hospital price of ${a!.name}`, { exact: true }).fill("1234.50");
  await page.getByLabel(`Pharmacy price of ${b!.name}`, { exact: true }).fill("99");
  await page.getByRole("button", { name: "Save prices" }).click();
  await expect(page.getByRole("button", { name: "Edit prices" })).toBeVisible();
  const after = (await app.api<InventoryView>("inventory.list")).rows;
  const prices = (rows: typeof before) => rows.map((r) => [r.id, r.costPrice, r.hospitalPrice, r.pharmacyPrice]);
  expect(prices(after)).toEqual(prices(before.map((r) => (r.id === a!.id ? { ...r, hospitalPrice: 123450 } : r.id === b!.id ? { ...r, pharmacyPrice: 9900 } : r))));
});

test("a new purchase with a new product; buying it again at another cost leaves its prices alone", async ({ app }) => {
  const { page } = app;
  const s = (await app.api<PurchasesView>("purchases.view")).suppliers.find((x) => !x.deleted)!;
  await app.go("purchases/edit");
  await page.getByLabel("Wholesaler", { exact: true }).selectOption(s.id);
  await page.getByPlaceholder("Search a product to add it").fill("E2E Suction tube");
  await page.getByRole("button", { name: /as a new product/ }).click();
  const box = page.getByRole("dialog", { name: "Add product" });
  await expect(box.getByLabel("Name", { exact: true })).toHaveValue("E2E Suction tube");
  await box.getByLabel("Code or barcode").fill("E2E-ST");
  await box.getByLabel("Cost (Rs)").fill("100");
  await box.getByLabel("Hospital price (Rs)").fill("150");
  await box.getByLabel("Pharmacy price (Rs)").fill("140");
  await box.getByRole("button", { name: "Save product" }).click();
  await page.getByLabel("Quantity of E2E Suction tube").fill("10");
  await expect(page.getByTestId("purchase-total")).toHaveText("Total Rs 1,000");
  await page.getByRole("button", { name: "Save and add to stock" }).click();
  await expect(page).toHaveURL(/#\/purchases\/[0-9a-f-]{36}$/);

  const row = async () => (await app.api<InventoryView>("inventory.list")).rows.find((r) => r.sku === "E2E-ST")!;
  const p = await row();
  expect(p).toMatchObject({ inStock: 10, hospitalPrice: 15000, pharmacyPrice: 14000 });
  await app.api("purchases.save", { supplierId: s.id, billRef: "", date: (await app.api<PurchasesView>("purchases.view")).today, status: "received", lines: [{ productId: p.id, qty: "5", rate: "120", batchNo: "", expiryDate: "" }] });
  expect(await row()).toMatchObject({ inStock: 15, hospitalPrice: 15000, pharmacyPrice: 14000 });
});

test("the bill as a picture: copied for WhatsApp, and saved", async ({ app }) => {
  const { id } = await sell(app);
  await app.go(`bills/${id}`);
  await app.page.getByRole("button", { name: "Copy for WhatsApp" }).click();
  await expect(app.page.getByText("Bill copied as a picture")).toBeVisible();
  const file = join(app.dir, "bill.png");
  await app.answerDialog(file);
  await app.page.getByRole("button", { name: "Save picture" }).click();
  await expect.poll(() => existsSync(file)).toBe(true);
  expect(readFileSync(file).subarray(1, 4).toString()).toBe("PNG");
  if (process.env["SHOTS"]) copyFileSync(file, `${process.env["SHOTS"]}/picture.png`);
});

test("add an expense from Home, edit it on Money, delete it and undo", async ({ app }) => {
  const { page } = app;
  const list = () => app.api<ExpenseRow[]>("expenses.list");
  const n = (await list()).length;
  await app.go("");
  await page.getByRole("button", { name: "Add expense" }).click();
  await page.getByLabel("What for?").fill("E2E tea");
  await page.getByLabel("Amount (Rs)").fill("250");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect.poll(async () => (await list()).length).toBe(n + 1);
  await app.go("money");
  await page.getByRole("button", { name: "Edit E2E tea" }).click();
  await page.getByLabel("Amount (Rs)").fill("300");
  await page.getByRole("button", { name: "Save expense" }).click();
  await expect.poll(async () => (await list()).find((e) => e.title === "E2E tea")?.amount).toBe(30000);
  await page.getByRole("button", { name: "Delete E2E tea" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(async () => (await list()).length).toBe(n);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await list()).length).toBe(n + 1);
});
