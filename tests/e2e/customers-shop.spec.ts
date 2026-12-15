import type { BillDetail, OrderView, PosData, PriceListView, ReturnRow } from "../../src/shared/api";
import { formatRs } from "../../src/shared/money";
import { expect, test } from "./fixture";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test("Returns page: find the bill, return one damaged and one good", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const sale = await app.api<{ id: string; invoiceNo: string }>("sales.create", {
    customerId: pos.customers.find((c) => c.isWalkIn)!.id,
    lines: [{ productId: p.id, qty: "3", unitPrice: String(p.pharmacyPrice / 100), batchId: b.id }],
    discount: "",
    method: "cash",
    advance: "",
    note: "",
  });
  const qtyNow = async () => (await app.api<PosData>("sales.pos")).batches.find((x) => x.id === b.id)!.qtyOnHand;

  await app.go("sale");
  await app.page.getByRole("button", { name: "Returns" }).click();
  await expect(app.page).toHaveURL(/#\/returns/);
  await app.page.getByPlaceholder("Bill no., customer or item").fill(sale.invoiceNo);
  const row = app.page.getByRole("row", { name: `Bill ${sale.invoiceNo}` });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Return" }).click();

  // Two come back: one damaged (written off), one back on the shelf. Done as two returns.
  await app.page.getByLabel(`Return quantity of ${p.name}`).fill("1");
  await app.page.getByLabel(`Condition of returned ${p.name}`).selectOption("damaged");
  await app.page.getByRole("button", { name: "Save return" }).click();
  await expect(app.page.getByText(/1 damaged written off/)).toBeVisible();
  await expect.poll(qtyNow).toBe(b.qtyOnHand - 3);

  await app.page.getByRole("button", { name: "Return items" }).click();
  await app.page.getByLabel(`Return quantity of ${p.name}`).fill("1");
  await app.page.getByRole("button", { name: "Save return" }).click();
  await expect.poll(qtyNow).toBe(b.qtyOnHand - 2);

  const bill = await app.api<BillDetail>("sales.bill", sale.id);
  expect(bill.lines[0]!.returned).toBe(2);
  expect(bill.returns.map((r) => r.damaged)).toEqual([1, 0]);
  await expect(app.page.getByText("1 damaged (written off)")).toBeVisible();
  const list = await app.api<{ returns: ReturnRow[] }>("sales.returns", sale.invoiceNo);
  expect(list.returns.filter((r) => r.saleId === sale.id).map((r) => r.damaged).sort()).toEqual([0, 1]);
});

test("price list: the hospital price for a hospital, never the cost; copies for WhatsApp", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const hospital = pos.customers.find((c) => c.type === "hospital" && !c.isWalkIn)!;
  const v = await app.api<PriceListView>("catalog.priceList", { type: "hospital" });
  const inList = pos.products.filter((x) => v.items.some((i) => i.id === x.id && i.inStock) && !/[()]/.test(x.name));
  const p = inList.find((x) => x.hospitalPrice !== x.pharmacyPrice) ?? inList[0]!;
  expect(JSON.stringify(v)).not.toMatch(/cost|pharmacyPrice|hospitalPrice/);

  await app.go("inventory");
  await app.page.getByRole("link", { name: "Price list" }).click();
  await app.page.getByTestId("price-for").selectOption(hospital.id);
  const sheet = app.page.getByTestId("price-sheet");
  await expect(sheet).toContainText(hospital.name);
  const row = sheet.getByRole("row").filter({ hasText: new RegExp(`^${esc(p.name)}`) }).first();
  await expect(row).toContainText(formatRs(p.hospitalPrice));
  if (p.pharmacyPrice !== p.hospitalPrice) await expect(row).not.toContainText(formatRs(p.pharmacyPrice));

  await app.page.getByRole("button", { name: "Copy for WhatsApp" }).click();
  const text = await app.electron.evaluate(({ clipboard }) => clipboard.readText());
  expect(text).toContain(`Price list for ${hospital.name}`);
  expect(text).toContain(`${p.name} (${p.unit}): ${formatRs(p.hospitalPrice)}`);

  await app.page.getByRole("button", { name: "Print" }).click();
  await expect.poll(() => app.printed()).toBe(1);
});

test("customer screen: a customer orders, staff put it on the bill and save it", async ({ app }) => {
  const pos = await app.api<PosData>("sales.pos");
  const pharmacy = pos.customers.find((c) => c.type === "pharmacy" && !c.isWalkIn)!;
  const stocked = new Set(pos.batches.filter((x) => x.status === "ok" && x.qtyOnHand > 5 && !x.expiryDate).map((x) => x.productId));
  const p = pos.products.find((x) => stocked.has(x.id))!;

  await app.go("sale");
  await app.page.getByRole("button", { name: /^Customer screen/ }).click();
  await app.page.getByLabel("Who is ordering").selectOption(pharmacy.id);
  const opened = app.electron.waitForEvent("window");
  await app.page.getByRole("button", { name: "Open customer screen" }).click();
  const shop = await opened;
  await shop.waitForLoadState("domcontentloaded");
  await expect(shop.getByRole("heading", { name: `Welcome, ${pharmacy.name}` })).toBeVisible();

  // The customer screen has no way into the app: no window.api, and the app refuses its calls.
  expect(await shop.evaluate(() => typeof (window as unknown as { api?: unknown }).api)).toBe("undefined");
  // …and the app's page can't use the customer screen's calls either.
  expect(await app.page.evaluate(() => typeof (window as unknown as { kiosk?: unknown }).kiosk)).toBe("undefined");

  await shop.getByPlaceholder("Search products").fill(p.name);
  const card = shop.getByRole("button", { name: new RegExp(`^Add ${esc(p.name)},`) }).first();
  await expect(card).toContainText(formatRs(p.pharmacyPrice));
  await card.click();
  await card.click();
  await shop.getByLabel("Note for the counter (optional)").fill("Please pack well");
  await shop.getByRole("button", { name: "Send order to the counter" }).click();
  await expect(shop.getByText("Thank you! Your order is sent.")).toBeVisible();

  // Staff side: the order is waiting.
  await expect(app.page.getByTestId("orders-btn")).toContainText("1 waiting");
  const [o] = await app.api<OrderView[]>("orders.waiting");
  expect(o).toMatchObject({ customerId: pharmacy.id, note: "Please pack well" });
  expect(o!.lines).toEqual([expect.objectContaining({ productId: p.id, qty: 2, unitPrice: p.pharmacyPrice })]);

  await app.page.getByTestId("orders-btn").click();
  await app.page.getByRole("button", { name: "Put on the bill" }).click();
  await expect(app.page.getByText(`From order ${o!.number}`)).toBeVisible();
  await expect(app.page.getByLabel(`Quantity of ${p.name}`)).toHaveValue("2");
  await expect(app.page.getByLabel("Customer")).toHaveValue(pharmacy.id);
  await app.page.getByRole("button", { name: /^Save bill/ }).click();
  await expect(app.page).toHaveURL(/#\/bills\//);
  expect(await app.api<OrderView[]>("orders.waiting")).toHaveLength(0);
  const id = app.page.url().split("/bills/")[1]!.split("?")[0]!;
  const bill = await app.api<BillDetail>("sales.bill", id);
  expect(bill.customer.id).toBe(pharmacy.id);
  expect(bill.paymentMethod).toBe("credit");
  expect(bill.lines.reduce((s, l) => s + l.qty, 0)).toBe(2);

  await app.go("sale");
  await app.page.getByRole("button", { name: /^Customer screen: on/ }).click();
  const closed = shop.waitForEvent("close");
  await app.page.getByRole("button", { name: "Close customer screen" }).click();
  await closed;
});

test("warranty: set in Settings, printed at the foot of every bill", async ({ app }) => {
  await app.go("settings");
  const card = app.page.locator("section", { has: app.page.getByRole("heading", { name: "Warranty on bills" }) });
  await card.getByLabel("Name (as on identity card)").fill("Ali Khan");
  await card.getByLabel("Father's name").fill("Aslam");
  await card.getByLabel("CNIC (identity number)").fill("12345-1234567-1");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(app.page.getByText("Warranty saved")).toBeVisible();

  const pos = await app.api<PosData>("sales.pos");
  const b = pos.batches.find((x) => x.status === "ok" && x.qtyOnHand > 1)!;
  const p = pos.products.find((x) => x.id === b.productId)!;
  const sale = await app.api<{ id: string }>("sales.create", {
    customerId: pos.customers.find((c) => c.isWalkIn)!.id,
    lines: [{ productId: p.id, qty: "1", unitPrice: String(p.pharmacyPrice / 100), batchId: b.id }],
    discount: "",
    method: "cash",
    advance: "",
    note: "",
  });
  await app.go(`bills/${sale.id}`);
  const w = app.page.getByRole("region", { name: "Warranty" });
  await expect(w).toContainText("I, Ali Khan S/O Aslam (CNIC 12345-1234567-1)");
  await expect(w).toContainText("section 23 of the Drugs Act 1976");
  await expect(w).toContainText("Expiry will be accepted up to 6 months");
  if (process.env.SHOT) await app.page.screenshot({ path: process.env.SHOT, fullPage: true });
});
