/**
 * The typed bridge between the screens and the app logic (brief §2).
 * The preload exposes `window.api` with exactly this shape; every call goes over IPC to
 * the main process, which validates it with Zod and runs it against SQLite.
 */
import type { Appearance } from "./appearance";
import type { BusinessInput, CategoriesInput, EditProductInput, NewProductInput, TaxInput } from "./schemas";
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
};

export type AppInfo = { version: string; dataFile: string; userData: string; packaged: boolean; integrity: string };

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

export interface Api {
  app: {
    info(): Promise<AppInfo>;
    openExternal(url: string): Promise<void>;
  };
  settings: {
    get(): Promise<SettingsView>;
    saveBusiness(input: BusinessInput): Promise<{ changed: boolean }>;
    saveTax(input: TaxInput): Promise<{ changed: boolean; message: string }>;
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
  dashboard: {
    summary(): Promise<DataSummary>;
    work(): Promise<WorkItem[]>;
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
  };
}

/** Channel names, shared by preload and main so they can't drift apart. */
export const CH = {
  appInfo: "app:info",
  openExternal: "app:open-external",
  settingsGet: "settings:get",
  settingsBusiness: "settings:business",
  settingsTax: "settings:tax",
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
  dashboardSummary: "dashboard:summary",
  dashboardWork: "dashboard:work",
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
