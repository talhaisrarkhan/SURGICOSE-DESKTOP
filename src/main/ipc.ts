/**
 * IPC handlers. Every call: the sender is checked, the input is parsed with Zod (rule 7),
 * and the result goes back as { ok, data } or { ok: false, error } with a message the owner
 * can read. Calls that change data tell every window to refetch (rule 6).
 */
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, nativeTheme, shell, type IpcMainInvokeEvent } from "electron";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { release } from "node:os";
import { basename, dirname, join } from "node:path";
import { eq } from "drizzle-orm";
import type Database from "better-sqlite3";
import log from "electron-log/main";
import { z, ZodError, type ZodType } from "zod";
import { CH, type AppearanceState, type Result } from "@shared/api";
import { PAGE_BG, type Appearance } from "@shared/appearance";
import { UserError } from "@shared/errors";
import {
  AppearanceInput,
  BusinessInput,
  CategoriesInput,
  CustomerInput,
  CustomerPaymentInput,
  CustomerScreenInput,
  KioskOrderInput,
  PriceListExcelInput,
  PriceListInput,
  DeleteCategoryInput,
  EditCustomerInput,
  EditProductInput,
  EditSupplierInput,
  ExternalUrl,
  IdInput,
  MoneyInput,
  NewProductInput,
  PrinterInput,
  LabelsInput,
  LicenceInput,
  SearchInput,
  ExpenseInput,
  ReportQuery,
  SupportOpenInput,
  SupportReplyInput,
  ReturnInput,
  SaleInput,
  SupplierInput,
  SupplierReturnInput,
  TaxInput,
  WarrantyInput,
  AddStockInput,
  BillsQuery,
  BinInput,
  EditBatchInput,
  EditExpenseInput,
  EditMoneyInput,
  EditReturnInput,
  EditSaleInput,
  EditStockChangeInput,
  EditSupplierReturnInput,
  HoldInput,
  PriceEditsInput,
  PurchaseInput,
  WriteOffInput,
} from "@shared/schemas";
import type { BackupRunner } from "./backup-runner";
import type { Db, Tx } from "./db/client";
import { settings } from "./db/schema";
import { audit } from "./services/audit";
import { stageRestore } from "./services/backup";
import { exportEverything } from "./services/export-all";
import { appearanceFile, dataFile, migrationsDir, restoreStaging, tmpFile } from "./paths";
import { readAppearance, writeAppearance } from "./services/appearance";
import { workItems } from "./services/dashboard";
import { MAX_UPLOAD_BYTES, processImage } from "./services/images";
import * as inv from "./services/inventory";
import * as pur from "./services/purchases";
import * as cus from "./services/customers";
import * as sal from "./services/sales";
import * as trc from "./services/trace";
import * as rep from "./services/reports";
import * as sup from "./services/support";
import * as mon from "./services/money";
import * as bin from "./services/bin";
import { UndoLog } from "./services/undo";
import type { SupportSync } from "./support-sync";
import type { UpdateService } from "./updater";
import type { CustomerScreen } from "./customer-screen";
import * as cat from "./services/catalog";
import { licencePublicKey, machineId, readLicence, requireLicence, saveLicence } from "./licence";
import { freeName, logFiles, newestBackup, supportZip } from "./services/support-export";
import { priceListFilename, priceListWorkbook, productsWorkbook, reportFilename, reportWorkbook, statementWorkbook } from "./services/report-excel";
import { activeCategories, highDemand, loadInventory, productDetail, productLedger, unitsInUse } from "./services/stock-queries";
import { getSettings, saveBusiness, saveTax, saveWarranty, settingsView } from "./services/settings";
import { today } from "@shared/dates";

export type Ctx = {
  sqlite: Database.Database;
  db: Db;
  integrity: string;
  isTrustedUrl: (url: string) => boolean;
  isCustomerUrl: (url: string) => boolean;
  backups: BackupRunner;
  support: SupportSync;
  updates: UpdateService;
  customerScreen: CustomerScreen;
  window: () => BrowserWindow | null;
};

/** A PNG drawn on the page (a bill picture). */
const Png = z.instanceof(Uint8Array).refine((b) => b.length < 30_000_000 && b[0] === 0x89 && b[1] === 0x50, "That is not a picture");

const broadcast = (channel: string, payload?: unknown) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(channel, payload));

function failure(e: unknown): Result<never> {
  if (e instanceof ZodError) {
    const i = e.issues[0];
    return { ok: false, error: i?.message ?? "Check the details and try again.", field: i?.path.join(".") || undefined };
  }
  if (e instanceof UserError) return { ok: false, error: e.message, field: e.field };
  log.error(e);
  return { ok: false, error: "Something went wrong and nothing was saved. Try again, and if it keeps happening, send a support question." };
}

export function appearanceState(a: Appearance): AppearanceState {
  return { appearance: a, dark: nativeTheme.shouldUseDarkColors };
}

/** Points Chromium's prefers-color-scheme at the saved mode and matches the window background. */
export function applyNativeTheme(a: Appearance) {
  if (nativeTheme.themeSource !== a.mode) nativeTheme.themeSource = a.mode;
  setWindowBackground();
}

function setWindowBackground() {
  const bg = nativeTheme.shouldUseDarkColors ? PAGE_BG.dark : PAGE_BG.light;
  BrowserWindow.getAllWindows().forEach((w) => w.setBackgroundColor(bg));
}

export function registerIpc(ctx: Ctx) {
  const tx = <T>(fn: (t: Tx) => T) => ctx.db.transaction(fn);
  const undo = new UndoLog(ctx.sqlite, ctx.db);
  // The licence (§6.15): without a valid one, changes are refused (read-only mode).
  const publicKey = licencePublicKey(app.isPackaged);
  const thisPc = machineId();
  let licence = readLicence(ctx.db, thisPc, publicKey);
  log.info(`licence ${licence.valid ? "valid" : licence.hasKey ? "INVALID" : "missing"} for ${thisPc}`);

  /**
   * writes: tell the screens to refetch; the change can be undone from its toast.
   * free: allowed in read-only mode (backups, support, preferences), and not undone.
   */
  const handle = <S extends ZodType | null, O>(
    channel: string,
    schema: S,
    fn: (input: S extends ZodType ? S["_output"] : undefined) => O | Promise<O>,
    opts: { writes?: boolean; free?: boolean; after?: () => void; customerScreen?: boolean } = {},
  ) => {
    // Each call answers one page only: the app's, or (customerScreen) the customer screen's.
    const allowed = opts.customerScreen ? ctx.isCustomerUrl : ctx.isTrustedUrl;
    ipcMain.handle(channel, async (e: IpcMainInvokeEvent, raw: unknown): Promise<Result<O>> => {
      if (!e.senderFrame || !allowed(e.senderFrame.url)) return { ok: false, error: "Blocked." };
      try {
        const input = (schema ? schema.parse(raw) : undefined) as S extends ZodType ? S["_output"] : undefined;
        if (opts.writes && !opts.free) requireLicence(licence);
        const recorded = opts.writes && !opts.free && !opts.customerScreen ? undo.record(() => fn(input)) : null;
        const data = await (recorded ? recorded.out : fn(input));
        if (opts.writes) broadcast(CH.evDataChanged);
        opts.after?.();
        return recorded?.token ? { ok: true, data, undo: recorded.token } : { ok: true, data };
      } catch (err) {
        return failure(err);
      }
    });
  };

  const parent = () => ctx.window() ?? undefined;
  /** Asks where to save an Excel file, then writes it. Null when cancelled. */
  const saveExcel = async (name: string, make: () => Promise<Buffer>) => {
    const win = ctx.window();
    if (!win) return null;
    const pick = await dialog.showSaveDialog(win, { title: "Export to Excel", defaultPath: join(app.getPath("documents"), name.replace(/[^\w .-]+/g, "-")), filters: [{ name: "Excel", extensions: ["xlsx"] }] });
    if (pick.canceled || !pick.filePath) return null;
    writeFileSync(pick.filePath, await make());
    return { path: pick.filePath };
  };

  handle(CH.undoRun, z.number().int(), (token) => undo.undo(token), { writes: true, free: true });

  handle(CH.appInfo, null, () => ({ version: app.getVersion(), dataFile: dataFile(), userData: app.getPath("userData"), packaged: app.isPackaged, integrity: ctx.integrity }));
  handle(CH.openExternal, ExternalUrl, (url) => shell.openExternal(url));
  handle(CH.copy, z.string().max(100_000), (text) => clipboard.writeText(text));
  handle(CH.copyImage, Png, async (png) => {
    const img = nativeImage.createFromBuffer(Buffer.from(png));
    if (img.isEmpty()) throw new UserError("The picture could not be made");
    await clipboard.write([new ClipboardItem({ "image/png": new Blob([new Uint8Array(img.toPNG())], { type: "image/png" }) })]);
  });
  handle(CH.saveImage, z.object({ name: z.string().max(120), png: Png }), async ({ name, png }) => {
    const win = ctx.window();
    if (!win) return null;
    const pick = await dialog.showSaveDialog(win, { title: "Save picture", defaultPath: join(app.getPath("pictures"), `${name.replace(/[^\w .-]+/g, "-")}.png`), filters: [{ name: "Picture", extensions: ["png"] }] });
    if (pick.canceled || !pick.filePath) return null;
    writeFileSync(pick.filePath, png);
    return { path: pick.filePath };
  });
  handle(CH.appShowData, null, () => shell.showItemInFolder(dataFile()));

  /* ------------------------------------------------------- licence, help (§6.15) */
  handle(CH.licStatus, null, () => licence);
  handle(
    CH.licSave,
    LicenceInput,
    (i) => {
      licence = tx((t) => saveLicence(t, thisPc, publicKey, i.business, i.key));
      log.info("licence saved for", licence.business);
      return licence;
    },
    { writes: true, free: true, after: () => ctx.support.kick() },
  );
  handle(CH.appSupportExport, null, async () => {
    // A fresh backup is the newest; if that fails (a damaged file), send the last good one.
    let backup: string | null;
    try {
      backup = (await ctx.backups.run("manual")).path;
    } catch (e) {
      log.error("support export: backup failed", e);
      backup = newestBackup(ctx.backups.places().primary);
    }
    const about = {
      "SURGICOZ version": app.getVersion(),
      "Windows version": release(),
      "Machine ID": thisPc,
      Licence: licence.valid ? `valid (${licence.business})` : licence.hasKey ? "key does not match" : "not entered",
      "Data file": dataFile(),
      "Data file check": ctx.integrity,
      Made: new Date().toString(),
    };
    const zip = supportZip({ backup, logs: logFiles(dirname(log.transports.file.getFile().path)), about });
    const desktop = app.getPath("desktop");
    const name = freeName(desktop, `SURGICOZ support ${today()}`);
    writeFileSync(join(desktop, name), zip);
    log.info("support export", name, zip.length);
    return { path: join(desktop, name), name };
  });
  handle(CH.appShowExport, z.string().max(1000), (p) => {
    if (dirname(p) !== app.getPath("desktop") || !basename(p).startsWith("SURGICOZ support")) throw new UserError("That file can't be shown.");
    shell.showItemInFolder(p);
  });

  handle(CH.updState, null, () => ctx.updates.get());
  handle(CH.updCheck, null, () => ctx.updates.check());
  handle(CH.updInstall, null, () => ctx.updates.install());

  handle(CH.settingsGet, null, () => settingsView(ctx.db));
  handle(CH.settingsBusiness, BusinessInput, (i) => saveBusiness(ctx.db, i), { writes: true });
  handle(CH.settingsTax, TaxInput, (i) => saveTax(ctx.db, i), { writes: true });
  handle(CH.settingsWarranty, WarrantyInput, (i) => saveWarranty(ctx.db, i), { writes: true });

  handle(CH.settingsChanges, null, () => bin.recentChanges(ctx.db));

  handle(CH.appearanceGet, null, () => appearanceState(readAppearance(appearanceFile())));
  handle(CH.appearanceSet, AppearanceInput, (i) => {
    const a = writeAppearance(appearanceFile(), i as Appearance);
    applyNativeTheme(a);
    return appearanceState(a);
  });

  /* ------------------------------------------------------- inventory (§6.5) */
  const w = { writes: true };
  handle(CH.invList, null, () => loadInventory(ctx.db, today()));
  handle(CH.invHot, null, () => highDemand(ctx.db, today()));
  handle(CH.invDetail, IdInput, (id) => productDetail(ctx.db, id, today()));
  handle(CH.invCategories, null, () => activeCategories(ctx.db));
  handle(CH.invUnits, null, () => unitsInUse(ctx.db));
  handle(CH.invCreate, NewProductInput, (i) => tx((t) => inv.createProduct(t, i, today())), w);
  handle(CH.invUpdate, EditProductInput, (i) => tx((t) => inv.updateProduct(t, i, today())), w);
  handle(CH.invRemove, IdInput, (id) => tx((t) => inv.deleteProduct(t, id)), w);
  handle(CH.invSaveCategories, CategoriesInput, (rows) => tx((t) => inv.saveCategories(t, rows)), w);
  handle(CH.invDeleteCategory, DeleteCategoryInput, (i) => tx((t) => inv.deleteCategory(t, i.id, i.moveToId)), w);
  handle(CH.invStopSale, IdInput, (id) => tx((t) => inv.stopSale(t, id)), w);
  handle(CH.invRelease, IdInput, (id) => tx((t) => inv.releaseSale(t, id)), w);
  handle(CH.invWriteOff, WriteOffInput, (i) => tx((t) => inv.writeOff(t, i.id, i.why, today())), w);
  handle(CH.invSavePrices, PriceEditsInput, (rows) => tx((t) => inv.savePrices(t, rows)), w);
  handle(CH.invAddStock, AddStockInput, (i) => tx((t) => inv.addStock(t, i, today())), w);
  handle(CH.invEditBatch, EditBatchInput, (i) => tx((t) => inv.editBatch(t, i, today())), w);
  handle(CH.invEditChange, EditStockChangeInput, (i) => tx((t) => inv.editStockChange(t, i, today())), w);
  handle(CH.invDeleteChange, IdInput, (id) => tx((t) => inv.deleteStockChange(t, id)), w);
  handle(CH.invExcel, null, () => saveExcel(`Products ${today()}.xlsx`, () => productsWorkbook(getSettings(ctx.db).businessName, loadInventory(ctx.db, today()).rows)));
  handle(
    CH.invUploadPhoto,
    IdInput,
    async (id) => {
      const win = parent();
      const opts = {
        title: "Choose a photo of this product",
        defaultPath: app.getPath("pictures"),
        filters: [{ name: "Photos", extensions: ["jpg", "jpeg", "png", "webp", "heic", "heif", "avif"] }],
        properties: ["openFile"] as "openFile"[],
      };
      const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      if (statSync(r.filePaths[0]).size > MAX_UPLOAD_BYTES) throw new UserError("That photo is too big. Use one under 8 MB.");
      const img = await processImage(readFileSync(r.filePaths[0]));
      return tx((t) => inv.setPhoto(t, id, img));
    },
    w,
  );
  handle(CH.invRemovePhoto, IdInput, (id) => tx((t) => inv.removePhoto(t, id)), w);
  handle(CH.invLedger, IdInput, (id) => productLedger(ctx.db, id));

  /* ------------------------------------------------------- purchases (§6.6) */
  handle(CH.purView, null, () => ({ today: today(), suppliers: pur.listSuppliers(ctx.db, today()), orders: pur.listPurchaseOrders(ctx.db), returns: pur.listSupplierReturns(ctx.db) }));
  handle(CH.purOrder, IdInput, (id) => pur.purchaseOrderDetail(ctx.db, id));
  handle(CH.purReturnable, IdInput, (id) => pur.returnableBatches(ctx.db, id));
  handle(CH.purSuggestions, null, () => pur.lowStockSuggestions(ctx.db, today()));
  handle(CH.purProducts, null, () => pur.productPickList(ctx.db));
  handle(CH.purAddSupplier, SupplierInput, (i) => tx((t) => pur.createSupplier(t, i)), w);
  handle(CH.purEditSupplier, EditSupplierInput, ({ id, ...i }) => tx((t) => pur.updateSupplier(t, id, i)), w);
  handle(CH.purDeleteSupplier, IdInput, (id) => tx((t) => pur.deleteSupplier(t, id)), w);
  handle(CH.purPay, MoneyInput, (i) => tx((t) => pur.paySupplier(t, i, today())), w);
  handle(CH.purRefund, MoneyInput, (i) => tx((t) => pur.receiveSupplierRefund(t, i, today())), w);
  handle(CH.purSave, PurchaseInput, (i) => tx((t) => pur.savePurchase(t, i, today())), w);
  handle(CH.purRemove, IdInput, (id) => tx((t) => pur.deletePurchase(t, id)), w);
  handle(CH.purStatement, IdInput, (id) => pur.supplierStatement(ctx.db, id));
  handle(CH.purReturnEdit, EditSupplierReturnInput, ({ id, ...i }) => tx((t) => pur.updateSupplierReturn(t, id, i, today())), w);
  handle(CH.purReturnDelete, IdInput, (id) => tx((t) => pur.deleteSupplierReturn(t, id)), w);
  handle(CH.purReturnStock, SupplierReturnInput, (i) => tx((t) => pur.returnToSupplier(t, i, today())), w);

  /* ------------------------------------------------- customers, sales (§6.2–6.4) */
  handle(CH.cusOptions, null, () => cus.activeCustomers(ctx.db));
  handle(CH.cusList, null, () => cus.customerList(ctx.db, today()));
  handle(CH.cusStatement, IdInput, (id) => cus.customerStatement(ctx.db, id));
  handle(CH.cusAdd, CustomerInput, (i) => tx((t) => cus.createCustomer(t, i)), w);
  handle(CH.cusEdit, EditCustomerInput, ({ id, ...i }) => tx((t) => cus.updateCustomer(t, id, i)), w);
  handle(CH.cusRemove, IdInput, (id) => tx((t) => cus.deleteCustomer(t, id)), w);
  handle(CH.cusPay, CustomerPaymentInput, (i) => tx((t) => cus.receivePayment(t, i, today())), w);
  handle(CH.salePos, null, () => sal.posData(ctx.db, today()));
  handle(CH.saleCreate, SaleInput, (i) => tx((t) => sal.createSale(t, i, today())), w);
  handle(CH.saleBill, IdInput, (id) => sal.saleDetail(ctx.db, id));
  handle(CH.saleList, BillsQuery, (q) => sal.listBills(ctx.db, q, today()));
  handle(CH.saleForEdit, IdInput, (id) => sal.saleForEdit(ctx.db, id));
  handle(CH.saleUpdate, EditSaleInput, ({ id, ...i }) => tx((t) => sal.updateSale(t, id, i, today())), w);
  handle(CH.saleRemove, IdInput, (id) => tx((t) => sal.deleteSale(t, id)), w);
  handle(CH.saleReturnEdit, EditReturnInput, ({ id, ...i }) => tx((t) => sal.updateReturn(t, id, i, today())), w);
  handle(CH.saleReturnDelete, IdInput, (id) => tx((t) => sal.deleteReturn(t, id)), w);
  handle(CH.cusExcel, IdInput, (id) => {
    const c = cus.customerList(ctx.db, today()).find((x) => x.id === id);
    if (!c) throw new UserError("Customer not found");
    return saveExcel(`Statement ${c.name} ${today()}.xlsx`, () => statementWorkbook(getSettings(ctx.db).businessName, c.name, cus.customerStatement(ctx.db, id)));
  });
  handle(CH.saleReturn, ReturnInput, (i) => tx((t) => sal.createReturn(t, i, today())), w);
  handle(CH.saleReturns, SearchInput, (q) => sal.listReturns(ctx.db, q));

  /* ------------------------------------- price list, customer screen and its orders */
  handle(CH.catPriceList, PriceListInput, ({ type }) => cat.priceList(ctx.db, type, today()));
  handle(CH.catPriceListExcel, PriceListExcelInput, (i) => {
    const v = cat.priceList(ctx.db, i.type, today());
    const shown = v.items.filter((x) => (!i.categoryId || x.categoryId === i.categoryId) && (!i.inStockOnly || x.inStock));
    return saveExcel(priceListFilename(v, i.forName), () => priceListWorkbook(v, shown, i.forName));
  });
  handle(CH.ordWaiting, null, () => cat.waitingOrders(ctx.db));
  handle(CH.ordHold, HoldInput, (i) => tx((t) => cat.holdBill(t, i)), w);
  handle(CH.ordCancel, IdInput, (id) => tx((t) => cat.cancelOrder(t, id)), w);
  handle(CH.csState, null, () => ctx.customerScreen.state());
  handle(CH.csOpen, CustomerScreenInput, ({ customerId }) => ctx.customerScreen.open(customerId));
  handle(CH.csClose, null, () => ctx.customerScreen.close());
  // The customer screen: it reads the list for the customer staff chose, and sends orders.
  handle(CH.kioskData, null, () => cat.kioskData(ctx.db, ctx.customerScreen.currentCustomer(), today()), { customerScreen: true });
  handle(CH.kioskOrder, KioskOrderInput, (i) => tx((t) => cat.createOrder(t, ctx.customerScreen.currentCustomer(), i, today())), {
    writes: true,
    customerScreen: true,
    after: () => ctx.customerScreen.notifyStaff(),
  });

  /* ------------------------------------------------- batch trace, labels (§6.8–6.9) */
  handle(CH.traceHome, null, () => trc.traceHome(ctx.db));
  handle(CH.traceSearch, SearchInput, (q) => {
    const now = today();
    const results = trc.searchBatches(ctx.db, q);
    const groups = new Set(results.map(trc.groupKey));
    return groups.size === 1 ? { trace: trc.traceBatch(ctx.db, results[0]!.id, now) } : { results };
  });
  handle(CH.traceBatch, IdInput, (id) => trc.traceBatch(ctx.db, id, today()));
  handle(CH.traceLabels, LabelsInput, (o) => trc.labelBatches(ctx.db, today(), o));

  /* ---------------------------------------------------------------- printing */
  handle(CH.printPrinters, null, async () => {
    const s = getSettings(ctx.db);
    const list = (await ctx.window()?.webContents.getPrintersAsync()) ?? [];
    return { printers: list.map((p) => ({ name: p.name, isDefault: !!(p as { isDefault?: boolean }).isDefault })), defaultPrinter: s.defaultPrinter, printOnSave: s.printOnSave };
  });
  handle(
    CH.printSave,
    PrinterInput,
    (i) =>
      tx((t) => {
        const before = getSettings(t);
        t.update(settings).set(i).where(eq(settings.id, 1)).run();
        audit(t, { action: "settings.printer", entity: "settings", entityId: "1", before: { defaultPrinter: before.defaultPrinter, printOnSave: before.printOnSave }, after: i });
        return { message: "Printer settings saved" };
      }),
    { writes: true, free: true },
  );
  handle(CH.printPage, z.object({ silent: z.boolean() }), async ({ silent }) => {
    const win = ctx.window();
    if (!win) return null;
    const printer = getSettings(ctx.db).defaultPrinter;
    const quiet = silent && !!printer;
    return new Promise<{ message: string } | null>((resolve, reject) =>
      win.webContents.print({ silent: quiet, deviceName: printer ?? undefined, printBackground: false, pageSize: "A4" }, (ok, reason) => {
        if (ok) resolve({ message: quiet ? `Sent to ${printer}` : "Printed" });
        else if (/cancel/i.test(reason)) resolve(null);
        else reject(new UserError(`The bill could not be printed (${reason}). Check the printer in Settings.`));
      }),
    );
  });
  handle(CH.printPdf, z.string().max(120), async (name) => {
    const win = ctx.window();
    if (!win) return null;
    const safe = name.replace(/[^\w .-]+/g, "-");
    const r = await dialog.showSaveDialog(win, { title: "Save as PDF", defaultPath: join(app.getPath("documents"), `${safe}.pdf`), filters: [{ name: "PDF", extensions: ["pdf"] }] });
    if (r.canceled || !r.filePath) return null;
    const pdf = await win.webContents.printToPDF({ pageSize: "A4", printBackground: false });
    writeFileSync(r.filePath, pdf);
    return { path: r.filePath };
  });

  /* ------------------------------------------- dashboard, reports, expenses (§6.1, §6.10) */
  handle(CH.dashboardView, null, () => rep.dashboard(ctx.db, today(), workItems(ctx.backups.status())));
  handle(CH.reportsGet, ReportQuery, ({ kind, end, start }) => rep.buildReport(ctx.db, kind, end, today(), start));
  handle(CH.reportsExcel, ReportQuery, ({ kind, end, start }) => {
    const report = rep.buildReport(ctx.db, kind, end, today(), start);
    return saveExcel(reportFilename(report), () => reportWorkbook(report));
  });

  /* ----------------------------------------------------- money, deleted items */
  handle(CH.expenseList, null, () => mon.listExpenses(ctx.db));
  handle(CH.expenseAdd, ExpenseInput, (i) => tx((t) => mon.createExpense(t, i, today())), w);
  handle(CH.expenseEdit, EditExpenseInput, ({ id, ...i }) => tx((t) => mon.updateExpense(t, id, i, today())), w);
  handle(CH.expenseRemove, IdInput, (id) => tx((t) => mon.deleteExpense(t, id)), w);
  handle(CH.moneyList, null, () => mon.listPayments(ctx.db));
  handle(CH.moneyEdit, EditMoneyInput, (i) => tx((t) => mon.updateMoney(t, i, today())), w);
  handle(CH.moneyRemove, IdInput, (id) => tx((t) => mon.deleteMoney(t, id)), w);
  handle(CH.binList, null, () => bin.listBin(ctx.db));
  handle(CH.binRestore, BinInput, ({ kind, id }) => tx((t) => bin.restoreFromBin(t, kind, id)), w);
  handle(CH.binHide, BinInput, (i) => tx((t) => bin.hideFromBin(t, i)), w);
  handle(CH.binEmpty, null, () => tx((t) => bin.hideFromBin(t)), w);

  /* ------------------------------------------------------------ support (§6.14) */
  handle(CH.supState, null, () => {
    const st = ctx.db.select({ key: settings.licenceKey, at: settings.supportSyncedAt }).from(settings).get();
    return { tickets: sup.listTickets(ctx.db), unread: sup.unreadCount(ctx.db), licensed: licence.valid && !!st?.key, syncedAt: st?.at ?? null };
  });
  handle(CH.supUnread, null, () => sup.unreadCount(ctx.db));
  handle(CH.supTicket, IdInput, (id) => sup.ticketView(ctx.db, id));
  // Not a "write" broadcast: it only changes the unread badge, which the page refreshes itself.
  handle(CH.supSeen, IdInput, (id) => tx((t) => sup.markSeen(t, id)));
  handle(CH.supOpen, SupportOpenInput, (i) => tx((t) => sup.openTicket(t, i)), { writes: true, free: true, after: () => ctx.support.kick() });
  handle(CH.supReply, SupportReplyInput, ({ id, body }) => tx((t) => sup.reply(t, id, body)), { writes: true, free: true, after: () => ctx.support.kick() });
  handle(CH.supClose, IdInput, (id) => tx((t) => sup.closeTicket(t, id)), { writes: true, free: true, after: () => ctx.support.kick() });
  handle(CH.supSync, null, async () => ({ outcome: await ctx.support.run() }));

  /* ---------------------------------------------------------- backup (§6.13) */
  handle(CH.backupStatus, null, () => ctx.backups.status());
  handle(
    CH.backupNow,
    null,
    async () => {
      const r = await ctx.backups.run("manual");
      const sec = r.secondary && "path" in r.secondary ? r.secondary.path : null;
      const missing = r.secondary && "skipped" in r.secondary;
      return { path: r.path, secondary: sec, message: missing ? "Backed up on this PC. The second folder was not found, so it got no copy." : sec ? "Backed up on this PC and in the second folder" : "Backed up on this PC" };
    },
    { writes: true, free: true },
  );
  handle(CH.backupOpenFolder, null, async () => {
    const err = await shell.openPath(ctx.backups.places().primary);
    if (err) throw new UserError("The backup folder could not be opened. Press Back up now first.");
  });
  const setFolder2 = (folder: string | null) => {
    ctx.db.transaction((tx) => {
      const before = getSettings(tx).backupFolder2;
      tx.update(settings).set({ backupFolder2: folder }).where(eq(settings.id, 1)).run();
      audit(tx, { action: "settings.backup_folder2", entity: "settings", entityId: "1", before: { backupFolder2: before }, after: { backupFolder2: folder } });
    });
  };
  handle(
    CH.backupChoose2,
    null,
    async () => {
      const w = parent();
      const opts = { title: "Choose a second backup folder", buttonLabel: "Use this folder", properties: ["openDirectory", "createDirectory"] as ("openDirectory" | "createDirectory")[] };
      const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
      if (r.canceled || !r.filePaths[0]) return null;
      if (r.filePaths[0] === ctx.backups.places().primary) throw new UserError("Choose a different folder from the main backup folder, ideally on a USB drive or Google Drive.");
      setFolder2(r.filePaths[0]);
      await ctx.backups.run("manual"); // give the new folder a copy straight away
      return ctx.backups.status();
    },
    { writes: true, free: true },
  );
  handle(
    CH.backupClear2,
    null,
    () => {
      setFolder2(null);
      return ctx.backups.status();
    },
    { writes: true, free: true },
  );

  let staged: string | null = null;
  handle(CH.backupPickRestore, null, async () => {
    const w = parent();
    const opts = {
      title: "Choose a SURGICOZ backup to restore",
      defaultPath: ctx.backups.places().primary,
      filters: [{ name: "SURGICOZ backup", extensions: ["db"] }],
      properties: ["openFile"] as "openFile"[],
    };
    const r = w ? await dialog.showOpenDialog(w, opts) : await dialog.showOpenDialog(opts);
    if (r.canceled || !r.filePaths[0]) return null;
    staged = null;
    if (r.filePaths[0] === dataFile()) throw new UserError("That is the data file in use now. Choose a backup file.");
    const info = stageRestore(r.filePaths[0], restoreStaging(), migrationsDir());
    staged = info.file;
    return info;
  });
  handle(CH.backupRestore, null, async () => {
    if (!staged) throw new UserError("Choose the backup to restore first.");
    await ctx.backups.restore(staged); // restarts the app
  });

  handle(CH.backupExportAll, null, async () => {
    const w = parent();
    const name = `SURGICOZ export ${today()}.zip`;
    const opts = { title: "Export everything", defaultPath: join(app.getPath("documents"), name), filters: [{ name: "Zip file", extensions: ["zip"] }] };
    const r = w ? await dialog.showSaveDialog(w, opts) : await dialog.showSaveDialog(opts);
    if (r.canceled || !r.filePath) return null;
    const zip = await exportEverything(ctx.sqlite, tmpFile(`surgicoz-export-${Date.now()}.db`));
    writeFileSync(r.filePath, zip);
    audit(ctx.db, { action: "backup.export_all", entity: "backup", after: { path: r.filePath, sizeBytes: zip.length } });
    return { path: r.filePath };
  });

  // Read synchronously by the preload, so the right colours are on before the first paint.
  ipcMain.on(CH.appearanceInitial, (e) => {
    e.returnValue = appearanceState(readAppearance(appearanceFile()));
  });

  // "System" mode: tell the screens when Windows switches light/dark.
  nativeTheme.on("updated", () => {
    setWindowBackground();
    broadcast(CH.evAppearance, appearanceState(readAppearance(appearanceFile())));
  });
}
