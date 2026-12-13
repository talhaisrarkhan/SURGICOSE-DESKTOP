/**
 * Starts the built app (out/) on its own copy of the demo database, licensed with a
 * throwaway key pair, offline, with the print and file dialogs answered by the test.
 */
import { test as base, expect, _electron as electron, type ElectronApplication, type Page } from "@playwright/test";
import { generateKeyPairSync, sign } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { formatMachineId, licenceMessage } from "../../src/main/licence-core";

export const ROOT = resolve(__dirname, "../..");
export const DEMO_DB = join(ROOT, "demo", "e2e.db");

const MACHINE = "E2E-TEST-PC";
const BUSINESS = "Sajjad Surgical Supply";
const pair = generateKeyPairSync("ed25519");
const PUB = pair.publicKey.export({ type: "spki", format: "der" }).toString("base64");
export const LICENCE_KEY = sign(null, Buffer.from(licenceMessage(formatMachineId(MACHINE), BUSINESS)), pair.privateKey).toString("base64url");

export type App = {
  electron: ElectronApplication;
  page: Page;
  dir: string;
  /** Calls window.api in the page. */
  api: <T>(fn: string, ...args: unknown[]) => Promise<T>;
  go: (route: string) => Promise<void>;
  /** Closes and starts the app again on the same data. */
  restart: () => Promise<void>;
  /** The next save/open dialog answers with this path. */
  answerDialog: (path: string) => Promise<void>;
  printed: () => Promise<number>;
};

async function launch(dir: string) {
  const app = await electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      SURGICOZ_USER_DATA: join(dir, "data"),
      SURGICOZ_BACKUPS_DIR: join(dir, "backups"),
      SURGICOZ_OFFLINE: "1",
      SURGICOZ_NO_RELAUNCH: "1",
      SURGICOZ_MACHINE_ID: MACHINE,
      SURGICOZ_LICENCE_PUBLIC_KEY: PUB,
    },
  });
  // No real printing or file dialogs in tests: count prints, answer dialogs from the test.
  await app.evaluate(({ dialog, webContents, app: a }) => {
    const g = globalThis as unknown as { __printed: number; __answer: string | null };
    g.__printed = 0;
    g.__answer = null;
    const answer = async () => (g.__answer ? { canceled: false, filePath: g.__answer, filePaths: [g.__answer] } : { canceled: true, filePath: "", filePaths: [] });
    dialog.showSaveDialog = answer as typeof dialog.showSaveDialog;
    dialog.showOpenDialog = answer as typeof dialog.showOpenDialog;
    const stub = (wc: Electron.WebContents) => {
      wc.print = ((_o: unknown, cb?: (ok: boolean, reason: string) => void) => {
        g.__printed++;
        cb?.(true, "");
      }) as typeof wc.print;
    };
    webContents.getAllWebContents().forEach(stub);
    a.on("web-contents-created", (_e, wc) => stub(wc));
  });
  const page = await app.firstWindow();
  await page.waitForLoadState("domcontentloaded");
  return { app, page };
}

export const test = base.extend<{ app: App; licensed: boolean }>({
  licensed: [true, { option: true }],
  app: async ({ licensed }, use) => {
    const dir = mkdtempSync(join(tmpdir(), "surgicoz-e2e-"));
    mkdirSync(join(dir, "data"));
    copyFileSync(DEMO_DB, join(dir, "data", "surgicoz.db"));
    let { app, page } = await launch(dir);
    const h: App = {
      dir,
      get electron() {
        return app;
      },
      get page() {
        return page;
      },
      api: (fn, ...args) =>
        page.evaluate(
          ([fn, args]) => {
            const [group, name] = (fn as string).split(".");
            const api = (window as unknown as { api: Record<string, Record<string, (...a: unknown[]) => Promise<unknown>>> }).api;
            return api[group!]![name!]!(...(args as unknown[]));
          },
          [fn, args] as const,
        ) as never,
      go: async (route) => {
        await page.evaluate((r) => (location.hash = `#/${r}`), route);
        await page.waitForTimeout(150);
      },
      restart: async () => {
        await app.close().catch(() => undefined);
        ({ app, page } = await launch(dir));
        await page.locator("#main").waitFor();
      },
      answerDialog: (path) => app.evaluate((_e, p) => void ((globalThis as unknown as { __answer: string }).__answer = p), path),
      printed: () => app.evaluate(() => (globalThis as unknown as { __printed: number }).__printed),
    } as App;
    await page.locator("#main").waitFor();
    // The demo database has no licence yet: enter the key once (it is kept in the data file).
    if (licensed) {
      await h.api("licence.save", { business: BUSINESS, key: LICENCE_KEY });
      await h.go("");
    }
    await use(h);
    await app.close().catch(() => undefined);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
});

export { expect };
