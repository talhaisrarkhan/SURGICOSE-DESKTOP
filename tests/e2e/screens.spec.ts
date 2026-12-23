import { writeFileSync } from "node:fs";
import { expect, test } from "./fixture";

/** Every screen opens on real-looking data, shows its heading and logs no error. SHOTS=<folder> also saves pictures. */
for (const small of [false, true])
test(`every screen opens without an error${small ? ", dark, in the smallest window" : ""}`, async ({ app }) => {
  const { page } = app;
  if (small) {
    await app.api("appearance.set", { mode: "dark", accent: "crimson" });
    await page.reload();
    await page.locator("#main").waitFor();
    // 1000 px wide whatever the window manager does: zoom until that is what fits.
    const zoom = (await page.evaluate(() => window.innerWidth)) / 1000;
    await app.electron.evaluate(({ BrowserWindow }, z) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(z), zoom);
    await expect.poll(() => page.evaluate(() => window.innerWidth)).toBeLessThan(1010);
  }
  const errors: string[] = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));

  type Row = { id: string };
  const bills = await app.api<{ rows: Row[] }>("sales.list", { q: "", filter: "credit", page: 0 });
  const inv = await app.api<{ rows: (Row & { inStock: number })[]; batches: Row[] }>("inventory.list");
  const buys = await app.api<{ orders: Row[]; suppliers: Row[] }>("purchases.view");
  const customers = await app.api<(Row & { balance: number; isWalkIn: boolean })[]>("customers.list");
  const owes = customers.find((c) => !c.isWalkIn && c.balance > 0) ?? customers[0]!;
  const product = inv.rows.find((r) => r.inStock > 0)!;

  const screens: [name: string, route: string, heading: RegExp][] = [
    ["home", "", /day,/],
    ["sale", "sale", /New sale/],
    ["bills", "bills", /^Bills$/],
    ["returns", "bills?tab=returns", /^Bills$/],
    ["bill", `bills/${bills.rows[0]!.id}`, /^Bill /],
    ["inventory", "inventory", /^Inventory$/],
    ["batches", "inventory?tab=batches", /^Inventory$/],
    ["order", "inventory?tab=order", /^Inventory$/],
    ["price-list", "inventory?tab=price", /^Inventory$/],
    ["product", `inventory/${product.id}`, /./],
    ["purchases", "purchases", /^Purchases$/],
    ["wholesalers", "purchases?tab=wholesalers", /^Purchases$/],
    ["sent-back", "purchases?tab=sent", /^Purchases$/],
    ["purchase", `purchases/${buys.orders[0]!.id}`, /./],
    ["purchase-new", "purchases/edit", /New purchase/],
    ["purchase-edit", `purchases/edit/${buys.orders[0]!.id}`, /Edit purchase/],
    ["wholesaler", `wholesalers/${buys.suppliers[0]!.id}`, /./],
    ["customers", "customers", /^Customers$/],
    ["customer", `customers/${owes.id}`, /./],
    ["money", "money", /^Money$/],
    ["payments", "money?tab=payments", /^Money$/],
    ["reports", "reports", /^Reports$/],
    ["report-dates", "reports?p=custom", /^Reports$/],
    ["report-items", "reports?tab=items", /^Reports$/],
    ["report-customers", "reports?tab=customers", /^Reports$/],
    ["report-bills", "reports?tab=bills", /^Reports$/],
    ["deleted", "deleted", /^Deleted items$/],
    ["trace", `trace?b=${inv.batches[0]!.id}`, /Batch trace/],
    ["labels", "trace/labels", /^Labels$/],
    ["settings", "settings", /^Settings$/],
    ["support", "support", /^Support$/],
    ["help", "help", /^Help$/],
    ["licence", "licence", /licence/i],
  ];
  for (const [name, route, heading] of screens) {
    await app.go(route);
    await expect(page.locator("h1").first(), name).toHaveText(heading);
    await expect(page.locator("#main").getByText("Loading…"), name).toHaveCount(0);
    // Nothing is wider than its screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} fits the window`).toBe(true);
    if (process.env["SHOTS"]) {
      await page.waitForTimeout(900);
      // Electron's own picture: Playwright crops a zoomed window.
      const png = await app.electron.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0]!.webContents.capturePage()).toPNG().toString("base64"));
      writeFileSync(`${process.env["SHOTS"]}/${small ? "small-" : ""}${name}.png`, Buffer.from(png, "base64"));
    }
  }
  expect(errors).toEqual([]);
});
