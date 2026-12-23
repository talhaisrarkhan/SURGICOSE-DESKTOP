import type { CategoryInfo, PosData, PurchasesView, ReturnableBatch, Saved } from "../../src/shared/api";
import { expect, test } from "./fixture";

const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

test("receive a purchase order with a batch and expiry; it shows in Inventory", async ({ app }) => {
  const pur = await app.api<PurchasesView>("purchases.view");
  const pos = await app.api<PosData>("sales.pos");
  const s = pur.suppliers.find((x) => !x.deleted)!;
  const p = pos.products[0]!;
  const line = { productId: p.id, qty: "12", rate: String(p.cost / 100), batchNo: "", expiryDate: "" };
  const po = await app.api<Saved>("purchases.save", { supplierId: s.id, billRef: "", date: today(), status: "ordered", lines: [line] });

  await app.go("purchases");
  await app.page.getByRole("link", { name: /^Receive PO-/ }).click();
  await expect(app.page).toHaveURL(new RegExp(`edit/${po.id}`));
  await app.page.getByLabel(`Batch no. of ${p.name}`).fill("E2E-B77");
  await app.page.getByLabel(`Expiry of ${p.name}`).fill(plusDays(400));
  await app.page.getByRole("button", { name: "Save and add to stock" }).click();
  await expect(app.page.getByText("E2E-B77")).toBeVisible();

  await app.go(`inventory/${p.id}`);
  await expect(app.page.getByText("E2E-B77").first()).toBeVisible();
  const after = await app.api<PosData>("sales.pos");
  expect(after.batches.find((x) => x.batchNo === "E2E-B77")).toMatchObject({ productId: p.id, qtyOnHand: 12, expiryDate: plusDays(400) });
});

test("stop sale of a batch: it can't be sold; release it and it can", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.batchNo.startsWith("DEMO") && x.status === "ok" && x.qtyOnHand > 2 && (x.expiryDate ?? "9") > today())!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const sell = () =>
    app.page.evaluate(
      (a) => (window as unknown as { api: { sales: { create: (x: unknown) => Promise<unknown> } } }).api.sales.create(a).then(() => "sold", (e: Error) => e.message),
      { customerId: pos.customers.find((c) => c.isWalkIn)!.id, lines: [{ productId: p.id, qty: "1", unitPrice: String(p.pharmacyPrice / 100), batchId: b.id }], discount: "", method: "cash" as const, advance: "", note: "" },
    );

  await app.go(`trace?b=${b.id}`);
  const stop = app.page.getByRole("button", { name: "Stop sale of batch" });
  await stop.click();
  await app.page.getByRole("button", { name: "Press again to stop sale" }).click();
  await expect(app.page.getByRole("button", { name: "Release for sale" })).toBeVisible();
  expect(await sell()).not.toBe("sold");

  await app.page.getByRole("button", { name: "Release for sale" }).click();
  await expect(app.page.getByRole("button", { name: "Stop sale of batch" })).toBeVisible();
  expect(await sell()).toBe("sold");
});

test("return stock to a wholesaler; the ledger shows it", async ({ app }) => {
  const pur = await app.api<PurchasesView>("purchases.view");
  let s = pur.suppliers[0]!;
  let rb: ReturnableBatch | undefined;
  for (const x of pur.suppliers.filter((y) => !y.deleted)) {
    rb = (await app.api<ReturnableBatch[]>("purchases.returnable", x.id)).find((r) => r.status === "ok" && r.qtyOnHand > 2);
    if (rb) {
      s = x;
      break;
    }
  }
  expect(rb).toBeTruthy();
  const owedBefore = s.owed;

  await app.go(`wholesalers/${s.id}`);
  await app.page.getByRole("button", { name: "Send stock back" }).click();
  await app.page.getByLabel(`Send back ${rb!.productName}`).first().fill("2");
  await app.page.getByRole("dialog").locator("button[type=submit]").click();
  await expect(app.page.getByRole("dialog")).toHaveCount(0);

  const after = (await app.api<PurchasesView>("purchases.view")).suppliers.find((x) => x.id === s.id)!;
  expect(after.owed).toBe(owedBefore - 2 * rb!.cost);
  const productId = (await app.api<PosData>("sales.pos")).batches.find((b) => b.id === rb!.id)!.productId;
  await app.go(`inventory/${productId}`);
  await expect(app.page.getByText(`Sent back to ${s.name}`).first()).toBeVisible();
});

test("overpay a wholesaler, they owe you, record their refund, balance is Rs 0", async ({ app }) => {
  const pur = await app.api<PurchasesView>("purchases.view");
  const s = pur.suppliers.find((x) => !x.deleted && x.owed > 0)!;
  const card = app.page.getByTestId("party-balance").locator("..");

  await app.go(`wholesalers/${s.id}`);
  await app.page.getByRole("button", { name: "Pay", exact: true }).click();
  await app.page.getByRole("dialog").getByLabel(/^Amount/).fill(String(s.owed / 100 + 500));
  await app.page.getByRole("dialog").locator("button[type=submit]").click();
  await expect(card).toContainText(/They owe you\s*Rs 500/);

  await app.page.getByRole("button", { name: "Money back from them" }).click();
  await app.page.getByRole("dialog").getByLabel(/^Amount/).fill("500");
  await app.page.getByRole("dialog").locator("button[type=submit]").click();
  await expect(card).toContainText(/You owe\s*Rs 0/);
  expect((await app.api<PurchasesView>("purchases.view")).suppliers.find((x) => x.id === s.id)!.owed).toBe(0);
});

test("add, rename and delete a category, moving its products", async ({ app }) => {
  const before = await app.api<CategoryInfo[]>("inventory.categories");
  const gone = before.find((c) => c.products > 0)!;

  await app.go("inventory");
  await app.page.getByRole("button", { name: "Categories" }).click();
  await app.page.getByPlaceholder("e.g. Sutures").fill("E2E Sutures");
  await app.page.getByPlaceholder("e.g. Sutures").press("Enter");
  await app.page.getByRole("button", { name: "Save categories" }).click();
  await expect.poll(async () => (await app.api<CategoryInfo[]>("inventory.categories")).some((c) => c.name === "E2E Sutures")).toBe(true);

  await app.go("bills");
  await app.go("inventory");
  await app.page.getByRole("button", { name: "Categories" }).click();
  await app.page.getByLabel("Category name").and(app.page.locator('[value="E2E Sutures"]')).fill("E2E Stitches");
  await app.page.getByRole("button", { name: "Save categories" }).click();
  await expect.poll(async () => (await app.api<CategoryInfo[]>("inventory.categories")).map((c) => c.name)).toContain("E2E Stitches");

  const target = (await app.api<CategoryInfo[]>("inventory.categories")).find((c) => c.name === "E2E Stitches")!;
  await app.go("bills");
  await app.go("inventory");
  await app.page.getByRole("button", { name: "Categories" }).click();
  await app.page.getByRole("button", { name: `Delete ${gone.name}` }).click();
  await app.page.getByRole("dialog").locator("select").selectOption(target.id);
  await app.page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect.poll(async () => (await app.api<CategoryInfo[]>("inventory.categories")).find((c) => c.id === target.id)?.products).toBe(gone.products);
  expect((await app.api<CategoryInfo[]>("inventory.categories")).some((c) => c.id === gone.id)).toBe(false);
});

test("a product with no stock gets its stock in hand from Edit, and can then be sold", async ({ app }) => {
  const cats = await app.api<CategoryInfo[]>("inventory.categories");
  const made = await app.api<Saved>("inventory.create", {
    name: "Opening stock test item", sku: "OPEN-E2E", categoryId: cats[0]!.id, unit: "pc", unitOther: "",
    cost: "40", hospital: "", pharmacy: "", minStock: "0", qty: "", batchNo: "", expiryDate: "",
  });
  await app.go("inventory");
  await app.page.getByPlaceholder("Search name or code").fill("OPEN-E2E");
  await app.page.getByRole("button", { name: "Edit Opening stock test item" }).click();
  await app.page.getByLabel("Stock in hand now").fill("7");
  await app.page.getByLabel("Batch no.").fill("OPN7");
  await app.page.getByRole("button", { name: "Save product" }).click();
  await expect.poll(async () => (await app.api<PosData>("sales.pos")).batches.filter((b) => b.productId === made.id).map((b) => [b.batchNo, b.qtyOnHand])).toEqual([["OPN7", 7]]);
});
