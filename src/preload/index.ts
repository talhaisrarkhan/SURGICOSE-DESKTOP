/**
 * The only bridge from the page to the app (contextBridge, sandboxed). It exposes
 * `window.api` with the shape in src/shared/api.ts and nothing else: no ipcRenderer,
 * no Node. It also applies the saved appearance before the page draws.
 */
import { contextBridge, ipcRenderer } from "electron";
import { CH, type Api, type AppearanceState, type Result, type UpdateState } from "@shared/api";
import { applyAppearanceAttrs } from "@shared/appearance";

/** An error from the app logic, with the message to show the owner. */
class ApiError extends Error {
  constructor(
    message: string,
    public field?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const call =
  <I, O>(channel: string) =>
  async (input?: I): Promise<O> => {
    const r = (await ipcRenderer.invoke(channel, input)) as Result<O>;
    if (!r.ok) throw new ApiError(r.error, r.field);
    return r.data;
  };

const listen = <T>(channel: string, cb: (v: T) => void) => {
  const fn = (_e: unknown, v: T) => cb(v);
  ipcRenderer.on(channel, fn);
  return () => {
    ipcRenderer.removeListener(channel, fn);
  };
};

const api: Api = {
  app: {
    info: call(CH.appInfo),
    openExternal: call(CH.openExternal),
    copy: call(CH.copy),
    showDataFile: call(CH.appShowData),
    supportExport: call(CH.appSupportExport),
    showExport: call(CH.appShowExport),
  },
  licence: { status: call(CH.licStatus), save: call(CH.licSave) },
  update: { state: call(CH.updState), check: call(CH.updCheck), install: call(CH.updInstall) },
  customers: {
    options: call(CH.cusOptions),
    list: call(CH.cusList),
    statement: call(CH.cusStatement),
    add: call(CH.cusAdd),
    edit: call(CH.cusEdit),
    remove: call(CH.cusRemove),
    pay: call(CH.cusPay),
  },
  sales: { pos: call(CH.salePos), create: call(CH.saleCreate), bill: call(CH.saleBill), latest: call(CH.saleLatest), returnItems: call(CH.saleReturn), returns: call(CH.saleReturns) },
  catalog: { priceList: call(CH.catPriceList), priceListExcel: call(CH.catPriceListExcel) },
  orders: { waiting: call(CH.ordWaiting), cancel: call(CH.ordCancel) },
  customerScreen: { state: call(CH.csState), open: call(CH.csOpen), close: call(CH.csClose) },
  trace: { home: call(CH.traceHome), search: call(CH.traceSearch), batch: call(CH.traceBatch), labels: call(CH.traceLabels) },
  print: { printers: call(CH.printPrinters), savePrinter: call(CH.printSave), page: call(CH.printPage), pdf: call(CH.printPdf) },
  settings: { get: call(CH.settingsGet), saveBusiness: call(CH.settingsBusiness), saveTax: call(CH.settingsTax), saveWarranty: call(CH.settingsWarranty) },
  appearance: { get: call(CH.appearanceGet), set: call(CH.appearanceSet) },
  inventory: {
    list: call(CH.invList),
    highDemand: call(CH.invHot),
    detail: call(CH.invDetail),
    categories: call(CH.invCategories),
    units: call(CH.invUnits),
    create: call(CH.invCreate),
    update: call(CH.invUpdate),
    remove: call(CH.invRemove),
    saveCategories: call(CH.invSaveCategories),
    deleteCategory: call(CH.invDeleteCategory),
    stopSale: call(CH.invStopSale),
    releaseSale: call(CH.invRelease),
    writeOff: call(CH.invWriteOff),
    uploadPhoto: call(CH.invUploadPhoto),
    removePhoto: call(CH.invRemovePhoto),
    ledger: call(CH.invLedger),
  },
  purchases: {
    view: call(CH.purView),
    order: call(CH.purOrder),
    returnable: call(CH.purReturnable),
    suggestions: call(CH.purSuggestions),
    products: call(CH.purProducts),
    addSupplier: call(CH.purAddSupplier),
    editSupplier: call(CH.purEditSupplier),
    deleteSupplier: call(CH.purDeleteSupplier),
    restoreSupplier: call(CH.purRestoreSupplier),
    pay: call(CH.purPay),
    refund: call(CH.purRefund),
    createOrder: call(CH.purCreateOrder),
    receive: call(CH.purReceive),
    returnStock: call(CH.purReturnStock),
  },
  dashboard: { summary: call(CH.dashboardSummary), view: call(CH.dashboardView) },
  reports: { get: call(CH.reportsGet), excel: call(CH.reportsExcel) },
  expenses: { add: call(CH.expenseAdd) },
  support: {
    state: call(CH.supState),
    unread: call(CH.supUnread),
    ticket: call(CH.supTicket),
    seen: call(CH.supSeen),
    open: call(CH.supOpen),
    reply: call(CH.supReply),
    close: call(CH.supClose),
    sync: call(CH.supSync),
  },
  backup: {
    status: call(CH.backupStatus),
    now: call(CH.backupNow),
    openFolder: call(CH.backupOpenFolder),
    chooseSecondFolder: call(CH.backupChoose2),
    clearSecondFolder: call(CH.backupClear2),
    pickRestore: call(CH.backupPickRestore),
    restore: call(CH.backupRestore),
    exportAll: call(CH.backupExportAll),
  },
  on: {
    dataChanged: (cb) => listen(CH.evDataChanged, cb),
    appearance: (cb) => listen<AppearanceState>(CH.evAppearance, cb),
    update: (cb) => listen<UpdateState>(CH.evUpdate, cb),
  },
};

contextBridge.exposeInMainWorld("api", api);

// Appearance before first paint: no white flash in dark mode.
const initial = ipcRenderer.sendSync(CH.appearanceInitial) as AppearanceState;
const paint = () => document.documentElement && applyAppearanceAttrs(document.documentElement, initial.appearance, initial.dark);
paint();
document.addEventListener("DOMContentLoaded", paint, { once: true });
