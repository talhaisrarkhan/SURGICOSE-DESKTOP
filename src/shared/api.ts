/**
 * The typed bridge between the screens and the app logic (brief §2).
 * The preload exposes `window.api` with exactly this shape; every call goes over IPC to
 * the main process, which validates it with Zod and runs it against SQLite.
 */
import type { Appearance } from "./appearance";
import type { z } from "zod";
import type { DayPoint, Report } from "./report";
import type { TicketStatus, TicketTopic } from "./support";
import type { CustomerScreenInput, KioskOrderInput, PriceListExcelInput, PriceListInput } from "./schemas";
import type { BusinessInput, ExpenseInput, LicenceInput, SupportOpenInput, SupportReplyInput, ReportQuery, CategoriesInput, EditProductInput, CustomerInput, CustomerPaymentInput, EditCustomerInput, EditSupplierInput, MoneyInput, LabelsInput, PrinterInput, ReturnInput, SaleInput, NewPoInput, NewProductInput, ReceiveInput, SupplierInput, SupplierReturnInput, TaxInput, WarrantyInput } from "./schemas";
import type { BatchLite } from "./stock";

/** What an IPC handler sends back. The preload turns `ok: false` into a thrown ApiError. */
export type Result<T> = { ok: true; data: T } | { ok: false; error: string; field?: string };

export type SettingsView = {
  businessName: string;
  address: string;
  phone: string;
  salesTaxEnabled: boolean;
  salesTaxRateBp: number;
  openingCash: number;
  startDate: string;
  invoicePrefix: string;
  warrantyName: string;
  warrantyFather: string;
  warrantyCnic: string;
  warrantyNotes: string;
};

export type AppInfo = { version: string; dataFile: string; userData: string; packaged: boolean; integrity: string };

/** The licence (§6.15). Without a valid one the app is read-only. */
export type LicenceStatus = { machineId: string; business: string; hasKey: boolean; valid: boolean };

/** Updates from GitHub Releases (§10). "dev": not an installed copy, so no updates. */
export type UpdateState = {
  status: "dev" | "idle" | "checking" | "none" | "downloading" | "ready" | "error";
  /** The version downloading or ready to install. */
  version: string | null;
  checkedAt: string | null;
};

export type AppearanceState = { appearance: Appearance; dark: boolean };

export type DataSummary = {
  products: number;
  productsWithPhoto: number;
  batches: number;
  unitsInStock: number;
  stockValue: number;
  wholesalers: number;
  owedToWholesalers: number;
};

export type BackupStatus = {
  /** Documents\\SURGICOZ Backups */
  primary: string;
  secondary: string | null;
  /** A second folder is set but not reachable now (USB drive out, cloud folder gone). */
  secondaryMissing: boolean;
  last: { at: string; path: string; kind: string; sizeBytes: number } | null;
  lastSecondaryAt: string | null;
  /** No backup in the second folder for 3 days (or no second folder at all). */
  secondaryStale: boolean;
  count: number;
};

/** A backup file the owner picked to restore, checked and ready. */
export type RestoreInfo = {
  file: string;
  sizeBytes: number;
  businessName: string;
  products: number;
  bills: number;
  lastActivity: string | null;
  /** "2026-12-13 10:32" from the file name, when it is one of ours. */
  takenAt: string | null;
};

/** One line in Today's work. `to` is the screen it opens. */
export type WorkItem = { tone: "bad" | "warn"; title: string; detail: string; to: string };

export type DashboardData = {
  today: string;
  salesToday: number;
  billsToday: number;
  profitToday: number;
  expensesToday: number;
  stockValue: number;
  products: number;
  creditToCollect: number;
  pastDue: number;
  series: DayPoint[];
  /** Up to 4: backup, biggest past-due customer, expired, expiring, below minimum. */
  work: WorkItem[];
  low: { id: string; name: string; unit: string; inStock: number; minStock: number }[];
  latest: LatestBill[];
};


/* --------------------------------------------------------------- inventory */

export type ProductRow = {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  costPrice: number;
  hospitalPrice: number;
  pharmacyPrice: number;
  minStock: number;
  hasExpiry: boolean;
  priceIsEstimate: boolean;
  imageVersion: number;
  hasPhoto: boolean;
  /** Sellable units (status ok, not expired). */
  inStock: number;
  sellableBatches: number;
  nextExpiry: string | null;
  /** "L4521A", "3 batches", "Not recorded" or "-". */
  batchLabel: string;
  low: boolean;
};

export type BatchRow = BatchLite & { productName: string; productUnit: string; supplierName: string | null };

export type InventoryView = {
  today: string;
  rows: ProductRow[];
  expiring: BatchRow[];
  expired: BatchRow[];
  stopped: BatchRow[];
  stockValue: number;
};

export type HotRow = { productId: string; bills: number; qty: number };

export type ProductImageInfo = { sourceUrl: string; license: string; attribution: string };

export type ProductDetail = ProductRow & {
  image: ProductImageInfo | null;
  batches: (BatchLite & { supplierName: string | null })[];
};

export type CategoryInfo = { id: string; name: string; products: number };

export type LedgerKind = "purchase" | "sale" | "return" | "supplier_return" | "write_off" | "adjustment" | "opening";

export type LedgerRow = {
  id: string;
  day: string;
  kind: LedgerKind;
  /** PO-12, SSS-1043, "Return on SSS-1043" or a note. */
  ref: string;
  party: string;
  /** The screen the reference opens, if any. */
  to: string | null;
  batchId: string;
  batchNo: string;
  qtyIn: number;
  qtyOut: number;
  balance: number;
};

export type LedgerView = { product: { id: string; name: string; sku: string; unit: string }; rows: LedgerRow[] };

/** What a save sends back: the toast text, and the product it was about. */
export type Saved = { id: string; message: string };

/* --------------------------------------------------------------- purchases */

export type Ageing = { d0to30: number; d31to60: number; over60: number };

export type SupplierCard = {
  id: string;
  name: string;
  address: string;
  phone: string;
  openingBalance: number;
  deleted: boolean;
  purchased: number;
  returned: number;
  paid: number;
  refunded: number;
  /** What you owe them; below zero, they owe you. */
  owed: number;
  openOrders: number;
  ageing: Ageing;
};

export type PoRow = {
  id: string;
  number: string;
  supplierId: string;
  supplierName: string;
  date: string;
  status: "ordered" | "received";
  billRef: string;
  receivedDate: string | null;
  items: number;
  total: number;
};

export type PoLine = {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unit: string;
  hasExpiry: boolean;
  qtyOrdered: number;
  qtyReceived: number;
  rate: number;
  batch: { batchNo: string; mfgDate: string | null; expiryDate: string | null } | null;
};

export type PoDetail = Omit<PoRow, "items" | "total"> & { lines: PoLine[]; total: number };

export type ReturnableBatch = {
  id: string;
  batchNo: string;
  expiryDate: string | null;
  qtyOnHand: number;
  cost: number;
  status: "ok" | "stopped" | "written_off";
  productName: string;
  sku: string;
  unit: string;
  poNumber: string | null;
};

export type SupplierReturnRow = { id: string; date: string; total: number; note: string; supplierName: string; units: number };

export type OrderSuggestion = { productId: string; name: string; sku: string; unit: string; rate: number; qty: number; inStock: number };

export type PickProduct = { id: string; name: string; sku: string; unit: string; cost: number; minStock: number };

export type PurchasesView = {
  today: string;
  suppliers: SupplierCard[];
  orders: PoRow[];
  returns: SupplierReturnRow[];
};

/* ---------------------------------------------------------- customers, sales */

export type CustomerType = "hospital" | "pharmacy" | "walkin";
export type CustomerOption = { id: string; name: string; type: CustomerType; location: string; isWalkIn: boolean };

export type CustomerRow = CustomerOption & {
  phone: string;
  whatsapp: string;
  email: string;
  openingBalance: number;
  balance: number;
  pastDue: number;
  ageing: Ageing;
  oldest: { saleId: string | null; invoiceNo: string; date: string | null; unpaid: number } | null;
};

export type StatementRow = { date: string | null; entry: string; saleId: string | null; bill: number; paid: number; balance: number };

export type PosProduct = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  categoryId: string;
  cost: number;
  hospitalPrice: number;
  pharmacyPrice: number;
  minStock: number;
  priceIsEstimate: boolean;
  imageVersion: number;
  hasPhoto: boolean;
};

export type PosData = {
  today: string;
  products: PosProduct[];
  batches: BatchLite[];
  categories: { id: string; name: string }[];
  customers: CustomerOption[];
  /** Sales tax rate in hundredths of a percent, or null when sales tax is off. */
  taxBp: number | null;
  printOnSave: boolean;
};

export type SaleMethod = "cash" | "jazzcash" | "bank" | "credit";

export type BillLine = {
  id: string;
  productId: string;
  batchId: string;
  qty: number;
  unitPrice: number;
  lineDiscount: number;
  lineTax: number;
  name: string;
  unit: string;
  sku: string;
  batchNo: string;
  expiryDate: string | null;
  returned: number;
};

export type BillDetail = {
  id: string;
  invoiceNo: string;
  date: string;
  createdAt: string;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paidAtSale: number;
  paymentMethod: SaleMethod;
  note: string;
  customer: { id: string; name: string; type: CustomerType; location: string; phone: string; whatsapp: string; isWalkIn: boolean };
  lines: BillLine[];
  returns: { id: string; date: string; total: number; cashRefund: number; refundMethod: string | null; note: string; damaged: number }[];
  returnedTotal: number;
  /** The customer's balance today; null for the walk-in customer. */
  balance: number | null;
};

export type SupportTicketRow = {
  id: string;
  number: number;
  subject: string;
  topic: TicketTopic;
  status: TicketStatus;
  lastMessageAt: string;
  last: string;
  unread: boolean;
  /** Something here hasn't reached SURGICOZ yet. */
  pending: boolean;
};
export type SupportTicketView = {
  id: string;
  number: number;
  subject: string;
  topic: TicketTopic;
  status: TicketStatus;
  pending: boolean;
  messages: { id: string; fromAdmin: boolean; body: string; createdAt: string; pending: boolean }[];
};
export type SupportState = { tickets: SupportTicketRow[]; unread: number; licensed: boolean; syncedAt: string | null };

export type LatestBill = { id: string; invoiceNo: string; date: string; total: number; method: SaleMethod; customer: string };
/* ------------------------------------------- price list, customer screen, orders */

/** A product as customers may see it: one price (theirs), never cost or the stock count. */
export type CatalogItem = {
  id: string;
  name: string;
  sku: string;
  unit: string;
  categoryId: string;
  category: string;
  price: number;
  inStock: boolean;
  imageVersion: number;
  hasPhoto: boolean;
};
export type Business = { name: string; address: string; phone: string };
export type PriceListView = { today: string; type: "hospital" | "pharmacy"; business: Business; categories: { id: string; name: string }[]; items: CatalogItem[] };
/** The customer screen: in-stock items only; `max` caps the quantity (not shown). */
export type KioskItem = CatalogItem & { max: number };
export type KioskData = { business: Business; customer: { name: string; isWalkIn: boolean }; categories: { id: string; name: string }[]; items: KioskItem[]; taxBp: number | null };
export type OrderView = {
  id: string;
  number: number;
  createdAt: string;
  customerId: string;
  customer: string;
  note: string;
  lines: { productId: string; qty: number; unitPrice: number; name: string; unit: string }[];
  total: number;
};
export type CustomerScreenState = { open: boolean; customerId: string | null };

/** The customer screen's only bridge (window.kiosk, a separate preload). */
export type KioskApi = {
  data(): Promise<KioskData>;
  order(input: In<typeof KioskOrderInput>): Promise<{ number: number; message: string }>;
  /** The screen was opened for another customer, or the products changed. */
  onChange(cb: () => void): () => void;
};

export type ReturnableBill = LatestBill & { walkIn: boolean; sold: number; returned: number };
export type ReturnRow = { id: string; saleId: string; date: string; total: number; cashRefund: number; invoiceNo: string; customer: string; units: number; damaged: number };

export type PrinterInfo = { printers: { name: string; isDefault: boolean }[]; defaultPrinter: string | null; printOnSave: boolean };

export type TraceStatus = "for_sale" | "stopped" | "expired" | "written_off" | "sold_out";
export type TraceBatch = {
  id: string;
  productId: string;
  batchNo: string;
  mfgDate: string | null;
  expiryDate: string | null;
  qtyOnHand: number;
  cost: number;
  status: "ok" | "stopped" | "written_off";
  createdAt: string;
  productName: string;
  sku: string;
  unit: string;
  pharmacyPrice: number;
};
export type TraceHome = { stopped: TraceBatch[]; inStock: TraceBatch[] };
export type Trace = {
  batch: TraceBatch;
  rows: (TraceBatch & { state: TraceStatus })[];
  sources: { batchId: string; supplier: string | null; poId: string | null; poNumber: string | null; billRef: string | null; date: string | null }[];
  inStock: number;
  status: TraceStatus;
  /** A batch row to stop or release with (the whole group follows), or null when not possible. */
  stopId: string | null;
  releaseId: string | null;
  sellable: number;
  sentOut: number;
  recipients: { customerId: string; customer: string; phone: string; isWalkIn: boolean; qty: number; bills: { saleId: string; invoiceNo: string; date: string }[] }[];
};
/** One search: a single batch group opens its trace; several give a list. */
export type TraceSearch = { trace: Trace } | { results: TraceBatch[] };
export type LabelRow = { id: string; productName: string; batchNo: string; expiryDate: string | null; qtyOnHand: number; price: number; code: string };

type In<T extends z.ZodType> = z.input<T>;

export interface Api {
  app: {
    info(): Promise<AppInfo>;
    openExternal(url: string): Promise<void>;
    copy(text: string): Promise<void>;
    /** Shows the data file in File Explorer. */
    showDataFile(): Promise<void>;
    /** Help → Support export: the newest backup and the logs, zipped to the Desktop. */
    supportExport(): Promise<{ path: string; name: string }>;
    /** Shows a file in File Explorer. Only files this app wrote to the Desktop. */
    showExport(path: string): Promise<void>;
  };
  licence: {
    status(): Promise<LicenceStatus>;
    save(input: In<typeof LicenceInput>): Promise<LicenceStatus>;
  };
  update: {
    state(): Promise<UpdateState>;
    check(): Promise<UpdateState>;
    /** Backs up, then restarts into the new version. */
    install(): Promise<void>;
  };
  settings: {
    get(): Promise<SettingsView>;
    saveBusiness(input: BusinessInput): Promise<{ changed: boolean }>;
    saveTax(input: TaxInput): Promise<{ changed: boolean; message: string }>;
    saveWarranty(input: WarrantyInput): Promise<{ changed: boolean }>;
  };
  appearance: {
    get(): Promise<AppearanceState>;
    set(a: Appearance): Promise<AppearanceState>;
  };
  inventory: {
    list(): Promise<InventoryView>;
    highDemand(): Promise<HotRow[]>;
    detail(id: string): Promise<ProductDetail | null>;
    categories(): Promise<CategoryInfo[]>;
    units(): Promise<string[]>;
    create(input: NewProductInput): Promise<Saved>;
    update(input: EditProductInput): Promise<Saved>;
    remove(id: string): Promise<Saved>;
    saveCategories(rows: CategoriesInput): Promise<{ message: string }>;
    deleteCategory(input: { id: string; moveToId: string | null }): Promise<{ message: string }>;
    stopSale(batchId: string): Promise<{ message: string }>;
    releaseSale(batchId: string): Promise<{ message: string }>;
    writeOff(batchId: string): Promise<{ message: string }>;
    /** Opens a file picker; null when the owner cancels. */
    uploadPhoto(productId: string): Promise<Saved | null>;
    removePhoto(productId: string): Promise<Saved>;
    ledger(productId: string): Promise<LedgerView | null>;
  };
  purchases: {
    view(): Promise<PurchasesView>;
    order(id: string): Promise<PoDetail | null>;
    returnable(supplierId: string): Promise<ReturnableBatch[]>;
    suggestions(): Promise<OrderSuggestion[]>;
    products(): Promise<PickProduct[]>;
    addSupplier(input: In<typeof SupplierInput>): Promise<Saved>;
    editSupplier(input: In<typeof EditSupplierInput>): Promise<Saved>;
    deleteSupplier(id: string): Promise<Saved>;
    restoreSupplier(id: string): Promise<Saved>;
    pay(input: In<typeof MoneyInput>): Promise<Saved>;
    refund(input: In<typeof MoneyInput>): Promise<Saved>;
    createOrder(input: In<typeof NewPoInput>): Promise<Saved>;
    receive(input: In<typeof ReceiveInput>): Promise<Saved & { warn: boolean }>;
    returnStock(input: In<typeof SupplierReturnInput>): Promise<Saved>;
  };
  customers: {
    options(): Promise<CustomerOption[]>;
    list(): Promise<CustomerRow[]>;
    statement(id: string): Promise<StatementRow[]>;
    add(input: In<typeof CustomerInput>): Promise<Saved>;
    edit(input: In<typeof EditCustomerInput>): Promise<Saved>;
    remove(id: string): Promise<Saved>;
    pay(input: In<typeof CustomerPaymentInput>): Promise<Saved>;
  };
  sales: {
    pos(): Promise<PosData>;
    create(input: In<typeof SaleInput>): Promise<Saved & { invoiceNo: string }>;
    bill(id: string): Promise<BillDetail | null>;
    latest(): Promise<LatestBill[]>;
    returnItems(input: In<typeof ReturnInput>): Promise<Saved>;
    /** The Returns page: bills matching a search, and the latest returns. */
    returns(query: string): Promise<{ bills: ReturnableBill[]; returns: ReturnRow[] }>;
  };
  catalog: {
    priceList(input: In<typeof PriceListInput>): Promise<PriceListView>;
    priceListExcel(input: In<typeof PriceListExcelInput>): Promise<{ path: string } | null>;
  };
  orders: {
    waiting(): Promise<OrderView[]>;
    cancel(id: string): Promise<{ message: string }>;
  };
  customerScreen: {
    state(): Promise<CustomerScreenState>;
    /** Opens the customer screen (on a second display when there is one) for this customer. */
    open(input: In<typeof CustomerScreenInput>): Promise<CustomerScreenState>;
    close(): Promise<CustomerScreenState>;
  };
  trace: {
    home(): Promise<TraceHome>;
    search(query: string): Promise<TraceSearch>;
    batch(id: string): Promise<Trace>;
    labels(input: In<typeof LabelsInput>): Promise<LabelRow[]>;
  };
  print: {
    printers(): Promise<PrinterInfo>;
    savePrinter(input: In<typeof PrinterInput>): Promise<{ message: string }>;
    /** Prints the page on screen: silently to the default printer if one is set, else with the print dialog. */
    page(opts: { silent: boolean }): Promise<{ message: string } | null>;
    /** Saves the page on screen as an A4 PDF. Null when cancelled. */
    pdf(name: string): Promise<{ path: string } | null>;
  };
  dashboard: {
    summary(): Promise<DataSummary>;
    view(): Promise<DashboardData>;
  };
  reports: {
    get(input: In<typeof ReportQuery>): Promise<Report>;
    /** Builds the Excel file and asks where to save it. Null when cancelled. */
    excel(input: In<typeof ReportQuery>): Promise<{ path: string } | null>;
  };
  expenses: {
    add(input: In<typeof ExpenseInput>): Promise<Saved>;
  };
  support: {
    state(): Promise<SupportState>;
    unread(): Promise<number>;
    ticket(id: string): Promise<SupportTicketView | null>;
    /** Marks the team's replies on this question as read. */
    seen(id: string): Promise<void>;
    open(input: In<typeof SupportOpenInput>): Promise<Saved>;
    reply(input: In<typeof SupportReplyInput>): Promise<Saved>;
    close(id: string): Promise<Saved>;
    /** Tries to send and fetch now. */
    sync(): Promise<{ outcome: "skipped" | "offline" | "refused" | "done" }>;
  };
  backup: {
    status(): Promise<BackupStatus>;
    now(): Promise<{ path: string; secondary: string | null; message: string }>;
    openFolder(): Promise<void>;
    chooseSecondFolder(): Promise<BackupStatus | null>;
    clearSecondFolder(): Promise<BackupStatus>;
    /** Opens a file picker and checks the chosen file. Null when the owner cancels. */
    pickRestore(): Promise<RestoreInfo | null>;
    /** Restores the file from pickRestore, after a before_restore backup. The app restarts. */
    restore(): Promise<void>;
    /** Saves a zip with the database and an Excel copy of every table. Null when cancelled. */
    exportAll(): Promise<{ path: string } | null>;
  };
  /** Main → screens notifications. Each returns an unsubscribe function. */
  on: {
    /** Something was saved: refetch what the screen shows (brief rule 6). */
    dataChanged(cb: () => void): () => void;
    /** Windows switched light/dark while the mode is "System". */
    appearance(cb: (s: AppearanceState) => void): () => void;
    /** An update was found, downloaded or failed. */
    update(cb: (s: UpdateState) => void): () => void;
  };
}

/** Channel names, shared by preload and main so they can't drift apart. */
export const CH = {
  appInfo: "app:info",
  appShowData: "app:show-data",
  appSupportExport: "app:support-export",
  appShowExport: "app:show-export",
  licStatus: "licence:status",
  licSave: "licence:save",
  updState: "update:state",
  updCheck: "update:check",
  updInstall: "update:install",
  evUpdate: "ev:update",
  evLicence: "ev:licence",
  openExternal: "app:open-external",
  copy: "app:copy",
  cusOptions: "customers:options",
  cusList: "customers:list",
  cusStatement: "customers:statement",
  cusAdd: "customers:add",
  cusEdit: "customers:edit",
  cusRemove: "customers:remove",
  cusPay: "customers:pay",
  salePos: "sales:pos",
  saleCreate: "sales:create",
  saleBill: "sales:bill",
  saleLatest: "sales:latest",
  saleReturn: "sales:return",
  saleReturns: "sales:returns",
  catPriceList: "catalog:price-list",
  catPriceListExcel: "catalog:price-list-excel",
  ordWaiting: "orders:waiting",
  ordCancel: "orders:cancel",
  csState: "customer-screen:state",
  csOpen: "customer-screen:open",
  csClose: "customer-screen:close",
  kioskData: "kiosk:data",
  kioskOrder: "kiosk:order",
  evKiosk: "ev:kiosk",
  traceHome: "trace:home",
  traceSearch: "trace:search",
  traceBatch: "trace:batch",
  traceLabels: "trace:labels",
  printPrinters: "print:printers",
  printSave: "print:save",
  printPage: "print:page",
  printPdf: "print:pdf",
  settingsGet: "settings:get",
  settingsBusiness: "settings:business",
  settingsTax: "settings:tax",
  settingsWarranty: "settings:warranty",
  appearanceGet: "appearance:get",
  appearanceSet: "appearance:set",
  appearanceInitial: "appearance:initial",
  invList: "inventory:list",
  invHot: "inventory:high-demand",
  invDetail: "inventory:detail",
  invCategories: "inventory:categories",
  invUnits: "inventory:units",
  invCreate: "inventory:create",
  invUpdate: "inventory:update",
  invRemove: "inventory:remove",
  invSaveCategories: "inventory:save-categories",
  invDeleteCategory: "inventory:delete-category",
  invStopSale: "inventory:stop-sale",
  invRelease: "inventory:release",
  invWriteOff: "inventory:write-off",
  invUploadPhoto: "inventory:upload-photo",
  invRemovePhoto: "inventory:remove-photo",
  invLedger: "inventory:ledger",
  purView: "purchases:view",
  purOrder: "purchases:order",
  purReturnable: "purchases:returnable",
  purSuggestions: "purchases:suggestions",
  purProducts: "purchases:products",
  purAddSupplier: "purchases:add-supplier",
  purEditSupplier: "purchases:edit-supplier",
  purDeleteSupplier: "purchases:delete-supplier",
  purRestoreSupplier: "purchases:restore-supplier",
  purPay: "purchases:pay",
  purRefund: "purchases:refund",
  purCreateOrder: "purchases:create-order",
  purReceive: "purchases:receive",
  purReturnStock: "purchases:return-stock",
  dashboardSummary: "dashboard:summary",
  dashboardView: "dashboard:view",
  reportsGet: "reports:get",
  reportsExcel: "reports:excel",
  expenseAdd: "expenses:add",
  supState: "support:state",
  supUnread: "support:unread",
  supTicket: "support:ticket",
  supSeen: "support:seen",
  supOpen: "support:open",
  supReply: "support:reply",
  supClose: "support:close",
  supSync: "support:sync",
  backupStatus: "backup:status",
  backupNow: "backup:now",
  backupOpenFolder: "backup:open-folder",
  backupChoose2: "backup:choose-second",
  backupClear2: "backup:clear-second",
  backupPickRestore: "backup:pick-restore",
  backupRestore: "backup:restore",
  backupExportAll: "backup:export-all",
  evDataChanged: "ev:data-changed",
  evAppearance: "ev:appearance",
} as const;
