/**
 * IPC handlers. Every call: the sender is checked, the input is parsed with Zod (rule 7),
 * and the result goes back as { ok, data } or { ok: false, error } with a message the owner
 * can read. Calls that change data tell every window to refetch (rule 6).
 */
import { app, BrowserWindow, ipcMain, nativeTheme, shell, type IpcMainInvokeEvent } from "electron";
import log from "electron-log/main";
import { ZodError, type ZodType } from "zod";
import { CH, type AppearanceState, type Result } from "@shared/api";
import { PAGE_BG, type Appearance } from "@shared/appearance";
import { UserError } from "@shared/errors";
import { AppearanceInput, BusinessInput, ExternalUrl, TaxInput } from "@shared/schemas";
import type { Db } from "./db/client";
import { appearanceFile, dataFile } from "./paths";
import { readAppearance, writeAppearance } from "./services/appearance";
import { dataSummary } from "./services/dashboard";
import { saveBusiness, saveTax, settingsView } from "./services/settings";

export type Ctx = { db: Db; integrity: string; isTrustedUrl: (url: string) => boolean };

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

  handle(CH.dashboardSummary, null, () => dataSummary(ctx.db));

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
