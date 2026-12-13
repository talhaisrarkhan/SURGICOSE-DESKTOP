/**
 * IPC handlers. Every call: the sender is checked, the input is parsed with Zod (rule 7),
 * and the result goes back as { ok, data } or { ok: false, error } with a message the owner
 * can read. Calls that change data tell every window to refetch (rule 6).
 */
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell, type IpcMainInvokeEvent } from "electron";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import type Database from "better-sqlite3";
import log from "electron-log/main";
import { ZodError, type ZodType } from "zod";
import { CH, type AppearanceState, type Result } from "@shared/api";
import { PAGE_BG, type Appearance } from "@shared/appearance";
import { UserError } from "@shared/errors";
import {
  AppearanceInput,
  BusinessInput,
  CategoriesInput,
  DeleteCategoryInput,
  EditProductInput,
  EditSupplierInput,
  ExternalUrl,
  IdInput,
  MoneyInput,
  NewPoInput,
  NewProductInput,
  ReceiveInput,
  SupplierInput,
  SupplierReturnInput,
  TaxInput,
} from "@shared/schemas";
import type { BackupRunner } from "./backup-runner";
import type { Db, Tx } from "./db/client";
import { settings } from "./db/schema";
import { audit } from "./services/audit";
import { stageRestore } from "./services/backup";
import { exportEverything } from "./services/export-all";
import { appearanceFile, dataFile, migrationsDir, restoreStaging, tmpFile } from "./paths";
import { readAppearance, writeAppearance } from "./services/appearance";
import { dataSummary, workItems } from "./services/dashboard";
import { MAX_UPLOAD_BYTES, processImage } from "./services/images";
import * as inv from "./services/inventory";
import * as pur from "./services/purchases";
import { activeCategories, highDemand, loadInventory, productDetail, productLedger, unitsInUse } from "./services/stock-queries";
import { getSettings, saveBusiness, saveTax, settingsView } from "./services/settings";
import { today } from "@shared/dates";

export type Ctx = { sqlite: Database.Database; db: Db; integrity: string; isTrustedUrl: (url: string) => boolean; backups: BackupRunner; window: () => BrowserWindow | null };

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
  const handle = <S extends ZodType | null, O>(
    channel: string,
    schema: S,
    fn: (input: S extends ZodType ? S["_output"] : undefined) => O | Promise<O>,
    opts: { writes?: boolean } = {},
  ) => {
    ipcMain.handle(channel, async (e: IpcMainInvokeEvent, raw: unknown): Promise<Result<O>> => {
      if (!e.senderFrame || !ctx.isTrustedUrl(e.senderFrame.url)) return { ok: false, error: "Blocked." };
      try {
        const input = (schema ? schema.parse(raw) : undefined) as S extends ZodType ? S["_output"] : undefined;
        const data = await fn(input);
        if (opts.writes) broadcast(CH.evDataChanged);
        return { ok: true, data };
      } catch (err) {
        return failure(err);
      }
    });
  };

  const parent = () => ctx.window() ?? undefined;

  handle(CH.appInfo, null, () => ({ version: app.getVersion(), dataFile: dataFile(), userData: app.getPath("userData"), packaged: app.isPackaged, integrity: ctx.integrity }));
  handle(CH.openExternal, ExternalUrl, (url) => shell.openExternal(url));

  handle(CH.settingsGet, null, () => settingsView(ctx.db));
  handle(CH.settingsBusiness, BusinessInput, (i) => saveBusiness(ctx.db, i), { writes: true });
  handle(CH.settingsTax, TaxInput, (i) => saveTax(ctx.db, i), { writes: true });

  handle(CH.appearanceGet, null, () => appearanceState(readAppearance(appearanceFile())));
  handle(CH.appearanceSet, AppearanceInput, (i) => {
    const a = writeAppearance(appearanceFile(), i as Appearance);
    applyNativeTheme(a);
    return appearanceState(a);
  });

  /* ------------------------------------------------------- inventory (§6.5) */
  const w = { writes: true };
  const tx = <T>(fn: (t: Tx) => T) => ctx.db.transaction(fn);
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
  handle(CH.invWriteOff, IdInput, (id) => tx((t) => inv.writeOff(t, id)), w);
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
  handle(CH.purRestoreSupplier, IdInput, (id) => tx((t) => pur.restoreSupplier(t, id)), w);
  handle(CH.purPay, MoneyInput, (i) => tx((t) => pur.paySupplier(t, i, today())), w);
  handle(CH.purRefund, MoneyInput, (i) => tx((t) => pur.receiveSupplierRefund(t, i, today())), w);
  handle(CH.purCreateOrder, NewPoInput, (i) => tx((t) => pur.createPurchaseOrder(t, i, today())), w);
  handle(CH.purReceive, ReceiveInput, (i) => tx((t) => pur.receivePurchaseOrder(t, i, today())), w);
  handle(CH.purReturnStock, SupplierReturnInput, (i) => tx((t) => pur.returnToSupplier(t, i, today())), w);

  handle(CH.dashboardSummary, null, () => dataSummary(ctx.db));
  handle(CH.dashboardWork, null, () => workItems(ctx.backups.status()));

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
    { writes: true },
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
    { writes: true },
  );
  handle(
    CH.backupClear2,
    null,
    () => {
      setFolder2(null);
      return ctx.backups.status();
    },
    { writes: true },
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
