/**
 * The typed bridge between the screens and the app logic (brief §2).
 * The preload exposes `window.api` with exactly this shape; every call goes over IPC to
 * the main process, which validates it with Zod and runs it against SQLite.
 */
import type { Appearance } from "./appearance";
import type { BusinessInput, TaxInput } from "./schemas";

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
