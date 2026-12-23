/**
 * Editing, deleting, putting back and undoing everything the owner enters. After every step
 * the stock moves must add up to the stock on hand, and money must follow the documents.
 */
import { mkdtempSync, readdirSync, readFileSync, writeFileSync, mkdirSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import * as t from "@main/db/schema";
import { openDatabase, type Db } from "@main/db/client";
import { hideFromBin, listBin, restoreFromBin } from "@main/services/bin";
import * as cat from "@main/services/catalog";
import * as cus from "@main/services/customers";
import * as inv from "@main/services/inventory";
import * as money from "@main/services/money";
import * as pur from "@main/services/purchases";
import * as rep from "@main/services/reports";
import * as sal from "@main/services/sales";
import { productLedger } from "@main/services/stock-queries";
import { UndoLog } from "@main/services/undo";
import { addDays } from "@shared/dates";
import * as S from "@shared/schemas";
import { MIGRATIONS, freshDb } from "./helpers";

const TODAY = "2026-12-13";
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

function shop() {
  const { db, sqlite } = freshDb();
  if (!db.select().from(t.settings).get()) db.insert(t.settings).values({ businessName: "Shop", startDate: "2026-12-01" }).run();
  const run = <T>(fn: (tx: Tx) => T) => {
    const out = db.transaction(fn);
    stockAddsUp(db);
    return out;
  };
  const category = db.insert(t.categories).values({ name: "Drips" }).returning().get().id;
  const walkIn =
    db.select().from(t.customers).where(eq(t.customers.type, "walkin")).get()?.id ?? db.insert(t.customers).values({ name: "Walk-in customer", type: "walkin" }).returning().get().id;
  const product = (sku: string, qty = "0") =>
    run((tx) =>
      inv.createProduct(tx, S.NewProductInput.parse({ name: `Item ${sku}`, sku, categoryId: category, unit: "pc", unitOther: "", cost: "60", hospital: "110", pharmacy: "100", minStock: "0", batchNo: "", expiryDate: "", qty }), TODAY),
    ).id;
  const customer = (name: string, type: "hospital" | "pharmacy" | "person" = "pharmacy", openingBalance = "0") =>
    run((tx) => cus.createCustomer(tx, S.CustomerInput.parse({ name, type, location: "", phone: "", whatsapp: "", email: "", openingBalance }))).id;
  const supplier = (name: string) => run((tx) => pur.createSupplier(tx, S.SupplierInput.parse({ name, address: "", phone: "", openingBalance: "0" }))).id;
  const sellInput = (customerId: string, lines: [string, number][], method = "cash", extra = {}) => ({
    customerId,
    lines: lines.map(([productId, qty]) => ({ productId, qty: String(qty), unitPrice: "100", batchId: null })),
    discount: "",
    method,
    advance: "",
    note: "",
    ...extra,
  });
  const sell = (...a: Parameters<typeof sellInput>) => run((tx) => sal.createSale(tx, S.SaleInput.parse(sellInput(...a)), TODAY));
  const buyInput = (supplierId: string, lines: [string, number, string][], extra = {}) => ({
    supplierId,
    billRef: "B-1",
    date: TODAY,
    status: "received",
    lines: lines.map(([productId, qty, rate]) => ({ productId, qty: String(qty), rate, batchNo: "L1", expiryDate: "2028-01-01" })),
    ...extra,
  });
  const buy = (...a: Parameters<typeof buyInput>) => run((tx) => pur.savePurchase(tx, S.PurchaseInput.parse(buyInput(...a)), TODAY));
  const onHand = (p: string) => db.all<{ n: number }>(sql`select coalesce(sum(qty_on_hand), 0) as n from batches where product_id = ${p}`)[0]!.n;
  const owes = (c: string) => cus.customerBalance(db, c);
  return { db, sqlite, run, walkIn, product, customer, supplier, sell, sellInput, buy, buyInput, onHand, owes };
}

function stockAddsUp(db: Db) {
  const bad = db.all(sql`select b.id, b.qty_on_hand, coalesce(sum(m.qty), 0) as moved from batches b left join stock_moves m on m.batch_id = b.id group by b.id having b.qty_on_hand <> moved or b.qty_on_hand < 0`);
  expect(bad).toEqual([]);
}

/** Every row of every table but the log. */
function dump(db: Db) {
  const names = db.all<{ name: string }>(sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name <> 'audit_log' and substr(name, 1, 2) <> '__'`);
  return Object.fromEntries(names.map(({ name }) => [name, db.all(sql.raw(`select * from "${name}" order by rowid`))]));
}

describe("editing and deleting a bill", () => {
  it("keeps the number, moves only the difference in stock, and changes what the customer owes", () => {
    const { db, run, product, customer, sell, sellInput, onHand, owes } = shop();
    const [a, b] = [product("A", "10"), product("B", "10")];
    const [c, d] = [customer("Care"), customer("Shifa", "hospital")];
    const s = sell(c, [[a, 4]], "credit");
    expect([onHand(a), owes(c)]).toEqual([6, 40000]);

    const day = addDays(TODAY, -3);
    run((tx) => sal.updateSale(tx, s.id, S.EditSaleInput.parse({ ...sellInput(d, [[a, 1], [b, 2]], "credit"), id: s.id, date: day }), TODAY));
    const after = sal.saleDetail(db, s.id)!;
    expect(after).toMatchObject({ invoiceNo: s.invoiceNo, date: day, total: 30000 });
    expect([onHand(a), onHand(b), owes(c), owes(d)]).toEqual([9, 8, 0, 30000]);
    expect(productLedger(db, a)!.rows.at(-1)!.balance).toBe(9);
  });

  it("can use the units the bill itself holds, but no more", () => {
    const { run, product, walkIn, sell, sellInput, onHand } = shop();
    const p = product("A", "5");
    const s = sell(walkIn, [[p, 5]]);
    const edit = (n: number) => run((tx) => sal.updateSale(tx, s.id, S.EditSaleInput.parse({ ...sellInput(walkIn, [[p, n]]), id: s.id, date: TODAY }), TODAY));
    expect(() => edit(6)).toThrow();
    expect(onHand(p)).toBe(0);
    edit(5);
    edit(3);
    expect(onHand(p)).toBe(2);
  });

  it("delete puts stock back and takes the money off; put back does the reverse, and needs the stock", () => {
    const { db, run, product, customer, sell, onHand, owes, walkIn } = shop();
    const p = product("A", "5");
    const c = customer("Care");
    const s = sell(c, [[p, 4]], "credit");
    const before = rep.buildReport(db, "7", TODAY, TODAY);
    run((tx) => sal.deleteSale(tx, s.id));
    expect([onHand(p), owes(c)]).toEqual([5, 0]);
    expect(rep.buildReport(db, "7", TODAY, TODAY).summary.soldFor).toBe(0);
    expect(sal.listBills(db, { q: "", filter: "all", page: 0 }, TODAY).count).toBe(0);
    expect(listBin(db)).toMatchObject([{ kind: "sale", id: s.id, amount: 40000 }]);

    const other = sell(walkIn, [[p, 3]]);
    expect(() => run((tx) => restoreFromBin(tx, "sale", s.id))).toThrow();
    run((tx) => sal.deleteSale(tx, other.id));
    run((tx) => restoreFromBin(tx, "sale", s.id));
    expect([onHand(p), owes(c)]).toEqual([1, 40000]);
    expect(rep.buildReport(db, "7", TODAY, TODAY).summary).toEqual(before.summary);
  });

  it("a bill with returns on it can't be changed until the return is deleted", () => {
    const { db, run, product, walkIn, sell, sellInput, onHand } = shop();
    const p = product("A", "5");
    const s = sell(walkIn, [[p, 4]]);
    const line = sal.saleDetail(db, s.id)!.lines[0]!;
    const back = (qty: string, damaged = false) => ({ lines: [{ saleLineId: line.id, qty, damaged }], refundMethod: "cash", note: "" });
    const r = run((tx) => sal.createReturn(tx, S.ReturnInput.parse({ saleId: s.id, ...back("2") }), TODAY));
    expect(onHand(p)).toBe(3);
    expect(() => run((tx) => sal.deleteSale(tx, s.id))).toThrow(/return/i);
    expect(() => run((tx) => sal.updateSale(tx, s.id, S.EditSaleInput.parse({ ...sellInput(walkIn, [[p, 1]]), id: s.id, date: TODAY }), TODAY))).toThrow(/return/i);

    const id = sal.listReturns(db)[0]!.id;
    expect(r.id).toBeTruthy();
    run((tx) => sal.updateReturn(tx, id, S.EditReturnInput.parse({ id, ...back("3") }), TODAY));
    expect(onHand(p)).toBe(4);
    run((tx) => sal.updateReturn(tx, id, S.EditReturnInput.parse({ id, ...back("3", true) }), TODAY));
    expect(onHand(p)).toBe(1);
    expect(() => run((tx) => sal.updateReturn(tx, id, S.EditReturnInput.parse({ id, ...back("5") }), TODAY))).toThrow();
    run((tx) => sal.deleteReturn(tx, id));
    expect(onHand(p)).toBe(1);
    run((tx) => restoreFromBin(tx, "return", id));
    run((tx) => sal.deleteReturn(tx, id));
    run((tx) => sal.deleteSale(tx, s.id));
    expect(onHand(p)).toBe(5);
  });
});

describe("purchases on one page", () => {
  it("on the way, then arrived, then corrected: stock, what is owed and cost follow; selling prices don't", () => {
    const { db, run, product, supplier, buyInput, onHand, sell, walkIn } = shop();
    const p = product("A");
    const w = supplier("A One");
    const prices = () => db.select({ h: t.products.hospitalPrice, p: t.products.pharmacyPrice }).from(t.products).where(eq(t.products.id, p)).get();
    const was = prices();
    const save = (qty: number, rate: string, extra = {}) => run((tx) => pur.savePurchase(tx, S.PurchaseInput.parse(buyInput(w, [[p, qty, rate]], extra)), TODAY));
    const { id } = save(10, "70", { status: "ordered" });
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([0, 0]);
    save(10, "70", { id });
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([10, 70000]);
    const s = sell(walkIn, [[p, 4]]);
    save(8, "80", { id });
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([4, 64000]);
    expect(sal.saleDetail(db, s.id)!.cost).toBe(4 * 8000);
    expect(prices()).toEqual(was);
    expect(() => save(3, "80", { id })).toThrow(); // 4 are already sold
    expect(() => run((tx) => pur.deletePurchase(tx, id))).toThrow();
    run((tx) => sal.deleteSale(tx, s.id));
    run((tx) => pur.deletePurchase(tx, id));
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([0, 0]);
    run((tx) => restoreFromBin(tx, "purchase", id));
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([8, 64000]);
  });

  it("stock sent back can be edited, deleted and put back", () => {
    const { db, run, product, supplier, buy, onHand } = shop();
    const p = product("A");
    const w = supplier("A One");
    buy(w, [[p, 10, "50"]]);
    const batchId = pur.returnableBatches(db, w)[0]!.id;
    const input = (qty: string) => ({ supplierId: w, date: TODAY, note: "", lines: [{ batchId, qty }] });
    run((tx) => pur.returnToSupplier(tx, S.SupplierReturnInput.parse(input("3")), TODAY));
    const id = pur.listSupplierReturns(db)[0]!.id;
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([7, 35000]);
    run((tx) => pur.updateSupplierReturn(tx, id, S.EditSupplierReturnInput.parse({ ...input("10"), id }), TODAY));
    expect([onHand(p), pur.supplierBalance(db, w)]).toEqual([0, 0]);
    expect(() => run((tx) => pur.updateSupplierReturn(tx, id, S.EditSupplierReturnInput.parse({ ...input("11"), id }), TODAY))).toThrow();
    run((tx) => pur.deleteSupplierReturn(tx, id));
    expect(onHand(p)).toBe(10);
    run((tx) => restoreFromBin(tx, "sent_back", id));
    expect(onHand(p)).toBe(0);
    const s = pur.supplierStatement(db, w);
    expect(s.at(-1)!.balance).toBe(pur.supplierBalance(db, w));
  });
});

describe("money, people and stock changes", () => {
  it("a payment can be corrected, deleted and put back", () => {
    const { db, run, customer, owes } = shop();
    const c = customer("Imran", "person", "500");
    expect(owes(c)).toBe(50000);
    expect(cus.activeCustomers(db).find((x) => x.id === c)).toMatchObject({ type: "person", balance: 50000 });
    run((tx) => cus.receivePayment(tx, S.CustomerPaymentInput.parse({ customerId: c, amount: "200", taxDeducted: "", method: "cash", date: TODAY, note: "" }), TODAY));
    const id = money.listPayments(db)[0]!.id;
    run((tx) => money.updateMoney(tx, S.EditMoneyInput.parse({ id, amount: "600", taxDeducted: "", method: "bank", date: TODAY, note: "x" }), TODAY));
    expect(owes(c)).toBe(-10000);
    run((tx) => money.deleteMoney(tx, id));
    expect([owes(c), money.listPayments(db).length]).toEqual([50000, 0]);
    run((tx) => restoreFromBin(tx, "payment", id));
    expect(owes(c)).toBe(-10000);
    expect(cus.customerStatement(db, c).at(-1)!.balance).toBe(-10000);
  });

  it("stock added, counted and taken off the shelf can be changed or deleted", () => {
    const { db, run, product, onHand } = shop();
    const p = product("A", "5");
    run((tx) => inv.addStock(tx, S.AddStockInput.parse({ productId: p, qty: "7", cost: "60", batchNo: "N7", expiryDate: "2028-01-01" }), TODAY));
    expect(onHand(p)).toBe(12);
    const batch = db.select().from(t.batches).where(eq(t.batches.batchNo, "N7")).get()!;
    run((tx) => inv.editBatch(tx, S.EditBatchInput.parse({ id: batch.id, batchNo: "N7", expiryDate: "2028-01-01", counted: "4", why: "Lost" }), TODAY));
    expect(onHand(p)).toBe(9);
    const lost = productLedger(db, p)!.rows.find((r) => r.qtyOut === 3)!;
    expect(lost.hand).toBe(true);
    expect(rep.buildReport(db, "7", TODAY, TODAY).summary.lost).toBe(3 * 6000);
    run((tx) => inv.editStockChange(tx, S.EditStockChangeInput.parse({ id: lost.id, qty: "-1", day: TODAY, note: "Lost" }), TODAY));
    expect(onHand(p)).toBe(11);
    const now = productLedger(db, p)!.rows.find((r) => r.qtyOut === 1)!;
    run((tx) => inv.deleteStockChange(tx, now.id));
    expect(onHand(p)).toBe(12);
    const gone = listBin(db).find((x) => x.kind === "stock")!;
    run((tx) => restoreFromBin(tx, "stock", gone.id));
    expect(onHand(p)).toBe(11);
  });

  it("delete for good only stops listing it: the record and the bills stay", () => {
    const { db, run, product, walkIn, sell } = shop();
    const p = product("A", "5");
    const s = sell(walkIn, [[p, 1]]);
    run((tx) => inv.deleteProduct(tx, p));
    run((tx) => hideFromBin(tx));
    expect(listBin(db)).toEqual([]);
    expect(sal.saleDetail(db, s.id)!.lines[0]!.name).toBe("Item A");
    product("A"); // its code is free again
  });

  it("a bill on hold comes back as it was", () => {
    const { db, run, product, walkIn } = shop();
    const p = product("A", "5");
    run((tx) => cat.holdBill(tx, S.HoldInput.parse({ customerId: walkIn, cart: '{"x":1}', lines: [{ productId: p, qty: 2, unitPrice: 9000 }] })));
    expect(cat.waitingOrders(db)).toMatchObject([{ source: "hold", cart: '{"x":1}', total: 18000 }]);
  });
});

describe("undo", () => {
  it("puts every table back exactly as it was, for each kind of change", () => {
    const { db, sqlite, product, customer, supplier, sell, buy, walkIn, sellInput, buyInput } = shop();
    const p = product("A", "20");
    const c = customer("Care");
    const w = supplier("A One");
    const s = sell(c, [[p, 4]], "credit");
    const line = sal.saleDetail(db, s.id)!.lines[0]!;
    const po = buy(w, [[p, 5, "70"]]);
    const u = new UndoLog(sqlite, db);
    const steps: ((tx: Tx) => unknown)[] = [
      (tx) => sal.createSale(tx, S.SaleInput.parse(sellInput(walkIn, [[p, 2]])), TODAY),
      (tx) => sal.updateSale(tx, s.id, S.EditSaleInput.parse({ ...sellInput(c, [[p, 9]], "credit"), id: s.id, date: TODAY }), TODAY),
      (tx) => sal.deleteSale(tx, s.id),
      (tx) => sal.createReturn(tx, S.ReturnInput.parse({ saleId: s.id, lines: [{ saleLineId: line.id, qty: "1", damaged: true }], refundMethod: "cash", note: "it's broken" }), TODAY),
      (tx) => pur.savePurchase(tx, S.PurchaseInput.parse(buyInput(w, [[p, 2, "75"]], { id: po.id })), TODAY),
      (tx) => pur.deletePurchase(tx, po.id),
      (tx) => cus.deleteCustomer(tx, c),
      (tx) => inv.deleteProduct(tx, p),
      (tx) => inv.savePrices(tx, S.PriceEditsInput.parse([{ id: p, cost: "61", pharmacy: "130" }])),
      (tx) => money.createExpense(tx, S.ExpenseInput.parse({ date: TODAY, title: "Tea", amount: "50", method: "cash" }), TODAY),
    ];
    for (const step of steps) {
      const before = dump(db);
      const { token } = u.record(() => db.transaction(step));
      expect(token).not.toBeNull();
      expect(dump(db)).not.toEqual(before);
      u.undo(token!);
      expect(dump(db)).toEqual(before);
      expect(() => u.undo(token!)).toThrow();
    }
    stockAddsUp(db);
  });
});

describe("updating a shop that already has data", () => {
  it("migration 0004 changes no value the owner entered", () => {
    const dir = mkdtempSync(join(tmpdir(), "surgicoz-mig-"));
    const old = join(dir, "drizzle");
    mkdirSync(join(old, "meta"), { recursive: true });
    const journal = JSON.parse(readFileSync(join(MIGRATIONS, "meta/_journal.json"), "utf8"));
    journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < 4);
    writeFileSync(join(old, "meta/_journal.json"), JSON.stringify(journal));
    for (const f of readdirSync(MIGRATIONS)) if (/^000[0-3].*\.sql$/.test(f)) copyFileSync(join(MIGRATIONS, f), join(old, f));

    const file = join(dir, "shop.db");
    const a = openDatabase(file, old);
    a.sqlite.exec(`
      insert into categories (id, name, created_at, updated_at) values ('c1', 'Drips', 'x', 'x');
      insert into products (id, sku, name, category_id, unit, cost_price, hospital_price, pharmacy_price, min_stock, has_expiry, price_is_estimate, created_at, updated_at) values ('p1', 'K1', 'Drip', 'c1', 'pc', 6012, 11099, 10001, 3, 0, 0, 'x', 'x');
      insert into batches (id, product_id, batch_no, qty_on_hand, cost, status, created_at, updated_at) values ('b1', 'p1', 'N', 7, 6012, 'ok', 'x', 'x');
      insert into customers (id, name, type, opening_balance, created_at, updated_at) values ('u1', 'Care', 'pharmacy', 12345, 'x', 'x');`);
    const tables = ["categories", "products", "batches", "customers"];
    const read = (o: typeof a) => tables.map((n) => o.sqlite.prepare(`select * from ${n}`).all() as Record<string, unknown>[]);
    const before = read(a);
    a.sqlite.close();
    const b = openDatabase(file, MIGRATIONS);
    const after = read(b);
    before.forEach((rows, i) => rows.forEach((r, j) => expect(after[i]![j]).toMatchObject(r)));
    b.sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  });
});
