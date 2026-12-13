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
  evDataChanged: "ev:data-changed",
  evAppearance: "ev:appearance",
} as const;
