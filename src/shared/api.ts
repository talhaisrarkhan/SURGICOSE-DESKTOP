/**
 * The typed bridge between the screens and the app logic (brief §2).
 * The preload exposes `window.api` with exactly this shape; every call goes over IPC to
 * the main process, which validates it with Zod and runs it against SQLite.
 */
import type { Appearance } from "./appearance";
import type { z } from "zod";
import type { DayPoint, Report } from "./report";
import type { TicketStatus, TicketTopic } from "./support";
import type { CustomerType } from "./sale";
import type { AddStockInput, BIN_KINDS, BillsQuery, BinInput, EditBatchInput, EditExpenseInput, EditMoneyInput, EditReturnInput, EditSaleInput, EditStockChangeInput, EditSupplierReturnInput, HoldInput, PriceEditsInput, PurchaseInput, WriteOffInput } from "./schemas";
import type { CustomerScreenInput, KioskOrderInput, PriceListExcelInput, PriceListInput } from "./schemas";
import type { BusinessInput, ExpenseInput, LicenceInput, SupportOpenInput, SupportReplyInput, ReportQuery, CategoriesInput, EditProductInput, CustomerInput, CustomerPaymentInput, EditCustomerInput, EditSupplierInput, MoneyInput, LabelsInput, PrinterInput, ReturnInput, SaleInput, NewProductInput, SupplierInput, SupplierReturnInput, TaxInput, WarrantyInput } from "./schemas";
import type { BatchLite } from "./stock";

/** What an IPC handler sends back. The preload turns `ok: false` into a thrown ApiError. */
export type Result<T> = { ok: true; data: T; /** Set when the change can be undone. */ undo?: number } | { ok: false; error: string; field?: string };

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
export type WorkIcon = "backup" | "orders" | "expired" | "expiring" | "low" | "purchase" | "owes";
export type WorkItem = { tone: "bad" | "warn" | "ok"; icon: WorkIcon; title: string; detail: string; action: string; to: string };

export type DashboardData = {
  today: string;
  business: string;
  salesToday: number;
  billsToday: number;
  salesYesterday: number;
  profitToday: number;
  moneyInToday: number;
  creditToCollect: number;
  owedToWholesalers: number;
  /** The last 14 days. */
  series: DayPoint[];
  /** "Needs you", most urgent kinds first. */
  work: WorkItem[];
  latest: LatestBill[];
};

/* ----------------------------------------------------- deleted items, undo */

export type BinKind = (typeof BIN_KINDS)[number];
export type BinItem = { kind: BinKind; id: string; name: string; amount: number | null; deletedAt: string };
export type ChangeRow = { id: string; at: string; action: string; before: string | null; after: string | null };

export type ExpenseRow = { id: string; date: string; title: string; amount: number; method: "cash" | "jazzcash" | "bank" };
/** A payment on the Money page. refund: money back from a wholesaler. */
export type MoneyEntry = {
  id: string;
  kind: "customer" | "supplier" | "refund";
  partyId: string;
  party: string;
  moneyIn: boolean;
  date: string;
  amount: number;
  taxDeducted: number;
  method: "cash" | "jazzcash" | "bank";
  note: string;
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
  /** Every batch with stock, earliest expiry first. */
  batches: BatchRow[];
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
  /** Made by hand (added, counted, taken off the shelf), so it can be edited or deleted here. */
  hand: boolean;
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
  lastPurchase: string | null;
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
  /** Product names, for the search box. */
  products: string;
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
  batch: { id: string; left: number; batchNo: string; mfgDate: string | null; expiryDate: string | null } | null;
};

export type PoDetail = Omit<PoRow, "items" | "total" | "products"> & { lines: PoLine[]; total: number };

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

export type SupplierReturnRow = { id: string; date: string; total: number; note: string; supplierId: string; supplierName: string; units: number; lines: { batchId: string; qty: number; name: string }[] };

export type OrderSuggestion = { productId: string; name: string; sku: string; unit: string; rate: number; qty: number; inStock: number; minStock: number; supplierId: string | null; supplierName: string | null };

export type PickProduct = { id: string; name: string; sku: string; unit: string; cost: number; minStock: number; inStock: number };

export type PurchasesView = {
  today: string;
  suppliers: SupplierCard[];
  orders: PoRow[];
  returns: SupplierReturnRow[];
};

/* ---------------------------------------------------------- customers, sales */

export type { CustomerType } from "./sale";
export type CustomerOption = { id: string; name: string; type: CustomerType; location: string; isWalkIn: boolean; /** What they owe now; below zero, paid in advance. */ balance: number };

export type CustomerRow = CustomerOption & {
  phone: string;
  whatsapp: string;
  email: string;
  openingBalance: number;
  pastDue: number;
  ageing: Ageing;
  lastBill: string | null;
  oldest: { saleId: string | null; invoiceNo: string; date: string | null; unpaid: number } | null;
};

/** `id` is the bill, return, payment, purchase… the entry is about. */
export type StatementRow = { kind: "opening" | "sale" | "return" | "payment" | "purchase" | "sent_back"; id: string | null; date: string | null; entry: string; saleId: string | null; bill: number; paid: number; balance: number };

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

/** A saved bill, opened on New sale to change it. */
export type SaleEdit = {
  id: string;
  invoiceNo: string;
  date: string;
  customerId: string;
  customer: Omit<CustomerOption, "balance">;
  discount: number;
  method: SaleMethod;
  advance: number;
  note: string;
  taxBp: number | null;
  lines: { productId: string; batchId: string; qty: number; unitPrice: number }[];
  products: PosProduct[];
  batches: BatchLite[];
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
  /** Private: what these items cost, and what was earned, after returns. Never printed. */
  cost: number;
  profit: number;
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

export type LatestBill = { id: string; invoiceNo: string; date: string; total: number; method: SaleMethod; customer: string; /** Different products on it. */ items: number; /** Units that came back. */ returned: number };
export type BillsPage = { rows: LatestBill[]; count: number; total: number; page: number; pages: number };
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
  source: "screen" | "hold";
  /** A held bill, as the screen saved it. */
  cart: string | null;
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

export type ReturnRow = {
  id: string;
  saleId: string;
  date: string;
  total: number;
  cashRefund: number;
  refundMethod: "cash" | "jazzcash" | "bank" | null;
  note: string;
  invoiceNo: string;
  customer: string;
  units: number;
  damaged: number;
  lines: { saleLineId: string; qty: number; damaged: boolean; name: string }[];
};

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
    /** Puts a PNG picture (a bill) on the clipboard, to paste in WhatsApp. */
    copyImage(png: Uint8Array): Promise<void>;
    /** Asks where to save a PNG picture. Null when cancelled. */
    saveImage(input: { name: string; png: Uint8Array }): Promise<{ path: string } | null>;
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
    changes(): Promise<ChangeRow[]>;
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
    /** Takes all that is left of a batch off the shelf. */
    writeOff(input: In<typeof WriteOffInput>): Promise<{ message: string }>;
    savePrices(rows: In<typeof PriceEditsInput>): Promise<{ message: string }>;
    addStock(input: In<typeof AddStockInput>): Promise<Saved>;
    editBatch(input: In<typeof EditBatchInput>): Promise<Saved>;
    editStockChange(input: In<typeof EditStockChangeInput>): Promise<Saved>;
    deleteStockChange(id: string): Promise<Saved>;
    /** Saves the product list as Excel. Null when cancelled. */
    excel(): Promise<{ path: string } | null>;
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
    pay(input: In<typeof MoneyInput>): Promise<Saved>;
    refund(input: In<typeof MoneyInput>): Promise<Saved>;
    /** Saves a purchase, new or changed, here or on the way. */
    save(input: In<typeof PurchaseInput>): Promise<Saved & { warn: boolean }>;
    remove(id: string): Promise<Saved>;
    statement(supplierId: string): Promise<StatementRow[]>;
    returnStock(input: In<typeof SupplierReturnInput>): Promise<Saved>;
    editReturn(input: In<typeof EditSupplierReturnInput>): Promise<Saved>;
    deleteReturn(id: string): Promise<Saved>;
  };
  customers: {
    options(): Promise<CustomerOption[]>;
    list(): Promise<CustomerRow[]>;
    statement(id: string): Promise<StatementRow[]>;
    add(input: In<typeof CustomerInput>): Promise<Saved>;
    edit(input: In<typeof EditCustomerInput>): Promise<Saved>;
    remove(id: string): Promise<Saved>;
    pay(input: In<typeof CustomerPaymentInput>): Promise<Saved>;
    /** Saves a customer's statement as Excel. Null when cancelled. */
    statementExcel(id: string): Promise<{ path: string } | null>;
  };
  money: {
    payments(): Promise<MoneyEntry[]>;
    edit(input: In<typeof EditMoneyInput>): Promise<Saved>;
    remove(id: string): Promise<Saved>;
  };
  bin: {
    list(): Promise<BinItem[]>;
    restore(input: In<typeof BinInput>): Promise<{ message: string }>;
    /** Stops listing it. The record stays in the data file. */
    hide(input: In<typeof BinInput>): Promise<{ message: string }>;
    empty(): Promise<{ message: string }>;
  };
  undo: {
    /** The token of the change just saved from this window, once. Null when it can't be undone. */
    take(): number | null;
    run(token: number): Promise<{ message: string }>;
  };
  sales: {
    pos(): Promise<PosData>;
    create(input: In<typeof SaleInput>): Promise<Saved & { invoiceNo: string }>;
    bill(id: string): Promise<BillDetail | null>;
    list(input: In<typeof BillsQuery>): Promise<BillsPage>;
    forEdit(id: string): Promise<SaleEdit>;
    update(input: In<typeof EditSaleInput>): Promise<Saved & { invoiceNo: string }>;
    remove(id: string): Promise<Saved>;
    returnItems(input: In<typeof ReturnInput>): Promise<Saved>;
    returns(query: string): Promise<ReturnRow[]>;
    editReturn(input: In<typeof EditReturnInput>): Promise<Saved>;
    deleteReturn(id: string): Promise<Saved>;
  };
  catalog: {
    priceList(input: In<typeof PriceListInput>): Promise<PriceListView>;
    priceListExcel(input: In<typeof PriceListExcelInput>): Promise<{ path: string } | null>;
  };
  orders: {
    waiting(): Promise<OrderView[]>;
    cancel(id: string): Promise<{ message: string }>;
    /** Puts the bill being made on hold. */
    hold(input: In<typeof HoldInput>): Promise<Saved>;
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
    view(): Promise<DashboardData>;
  };
  reports: {
    get(input: In<typeof ReportQuery>): Promise<Report>;
    /** Builds the Excel file and asks where to save it. Null when cancelled. */
    excel(input: In<typeof ReportQuery>): Promise<{ path: string } | null>;
  };
  expenses: {
    list(): Promise<ExpenseRow[]>;
    add(input: In<typeof ExpenseInput>): Promise<Saved>;
    edit(input: In<typeof EditExpenseInput>): Promise<Saved>;
    remove(id: string): Promise<Saved>;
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
  copyImage: "app:copy-image",
  saveImage: "app:save-image",
  cusOptions: "customers:options",
  cusList: "customers:list",
  cusStatement: "customers:statement",
  cusAdd: "customers:add",
  cusEdit: "customers:edit",
  cusRemove: "customers:remove",
  cusPay: "customers:pay",
  cusExcel: "customers:excel",
  salePos: "sales:pos",
  saleCreate: "sales:create",
  saleBill: "sales:bill",
  saleList: "sales:list",
  saleForEdit: "sales:for-edit",
  saleUpdate: "sales:update",
  saleRemove: "sales:remove",
  saleReturnEdit: "sales:return-edit",
  saleReturnDelete: "sales:return-delete",
  moneyList: "money:list",
  moneyEdit: "money:edit",
  moneyRemove: "money:remove",
  binList: "bin:list",
  binRestore: "bin:restore",
  binHide: "bin:hide",
  binEmpty: "bin:empty",
  undoRun: "undo:run",
  saleReturn: "sales:return",
  saleReturns: "sales:returns",
  catPriceList: "catalog:price-list",
  catPriceListExcel: "catalog:price-list-excel",
  ordWaiting: "orders:waiting",
  ordCancel: "orders:cancel",
  ordHold: "orders:hold",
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
  settingsChanges: "settings:changes",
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
  invSavePrices: "inventory:save-prices",
  invAddStock: "inventory:add-stock",
  invEditBatch: "inventory:edit-batch",
  invEditChange: "inventory:edit-change",
  invDeleteChange: "inventory:delete-change",
  invExcel: "inventory:excel",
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
  purPay: "purchases:pay",
  purRefund: "purchases:refund",
  purSave: "purchases:save",
  purRemove: "purchases:remove",
  purStatement: "purchases:statement",
  purReturnEdit: "purchases:return-edit",
  purReturnDelete: "purchases:return-delete",
  purReturnStock: "purchases:return-stock",
  dashboardView: "dashboard:view",
  reportsGet: "reports:get",
  reportsExcel: "reports:excel",
  expenseAdd: "expenses:add",
  expenseList: "expenses:list",
  expenseEdit: "expenses:edit",
  expenseRemove: "expenses:remove",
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
