/**
 * SURGICOZ main process: one window, one SQLite file, no server.
 * Security follows Electron's checklist: context isolation, sandbox, no node in the page,
 * a strict CSP (index.html), navigation and new windows blocked, external links only
 * through shell.openExternal and only for https.
 */
import { app, BrowserWindow, dialog, protocol, session, shell } from "electron";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import log from "electron-log/main";
import { PAGE_BG } from "@shared/appearance";
import { hasData, hasPendingMigrations, openRaw, runMigrations, type Opened } from "./db/client";
import { BackupRunner } from "./backup-runner";
import { writeBackupFile } from "./services/backup";
import { appearanceState, applyNativeTheme, registerIpc } from "./ipc";
import { SupportSync } from "./support-sync";
import { UpdateService } from "./updater";
import { CustomerScreen } from "./customer-screen";
import { CH } from "@shared/api";
import { appearanceFile, backupsDir, dataFile, migrationsDir, resourcesRoot } from "./paths";
import { readAppearance } from "./services/appearance";
import { clearStarterData, isEmpty, seedFirstRun, unusedStarterData } from "./services/seed";
import { productImage } from "./services/stock-queries";
import type { Db } from "./db/client";

// Tests and the demo database run against their own folder, never the real data file.
if (process.env["SURGICOZ_USER_DATA"]) app.setPath("userData", process.env["SURGICOZ_USER_DATA"]);

// Date boxes show day/month/year, as written in Pakistan.
app.commandLine.appendSwitch("lang", "en-GB");

log.initialize();
log.transports.file.level = "info";
process.on("uncaughtException", (e) => log.error("uncaught", e));
process.on("unhandledRejection", (e) => log.error("unhandled rejection", e));

const DEV_URL = process.env["ELECTRON_RENDERER_URL"]?.replace(/\/$/, "");
const RENDERER_FILE = join(__dirname, "../renderer/index.html");
const CUSTOMER_FILE = join(__dirname, "../renderer/customer.html");
const rendererFileUrl = pathToFileURL(RENDERER_FILE).href;
const customerFileUrl = pathToFileURL(CUSTOMER_FILE).href;
const page = (url: string) => url.split(/[?#]/)[0]!;

/** Only the app's own page may call the app's API. */
const isTrustedUrl = (url: string) => (DEV_URL ? [DEV_URL, `${DEV_URL}/`, `${DEV_URL}/index.html`].includes(page(url)) : page(url) === rendererFileUrl);
/** The customer screen's page: it may call only the customer screen's two calls. */
const isCustomerUrl = (url: string) => (DEV_URL ? page(url) === `${DEV_URL}/customer.html` : page(url) === customerFileUrl);
const isAppPage = (url: string) => isTrustedUrl(url) || isCustomerUrl(url);

let win: BrowserWindow | null = null;

/**
 * Product photos are served from the database as surgicoz-img://product/<id>/<thumb|large>?v=<n>.
 * Nothing is loaded from the internet (brief §1).
 */
const IMG_SCHEME = "surgicoz-img";
protocol.registerSchemesAsPrivileged([{ scheme: IMG_SCHEME, privileges: { standard: true, secure: true } }]);

// One copy only: a second launch focuses the open window.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(start).catch((e) => {
    log.error("start-up failed", e);
    dialog.showErrorBox("SURGICOZ could not start", `${e instanceof Error ? e.message : String(e)}\n\nThe log is in ${app.getPath("logs")}.`);
    app.exit(1);
  });
}

async function openData(): Promise<Opened> {
  const opened = openRaw(dataFile());
  if (opened.integrity !== "ok") {
    log.error("integrity check failed", opened.integrity);
    dialog.showMessageBoxSync({
      type: "warning",
      title: "SURGICOZ",
      message: "The data file did not pass its safety check.",
      detail: "Restore the newest backup from Settings → Backup, or contact SURGICOZ support. Your backups are in Documents\\SURGICOZ Backups.",
    });
  }
  // An update brought new tables or columns: keep a copy of the data exactly as it was first.
  if (hasData(opened.sqlite) && hasPendingMigrations(opened.sqlite, migrationsDir())) {
    const b = await writeBackupFile(opened.sqlite, backupsDir(), "before_update");
    log.info("before_update backup", b.path);
  }
  runMigrations(opened.db, migrationsDir());
  if (isEmpty(opened.db)) {
    const s = await seedFirstRun(opened.db, resourcesRoot(), "products");
    log.info("first run: seeded", s);
  } else if (unusedStarterData(opened.db)) {
    // Installed before v0.3.0 and never used: keep the product list, take the starter stock away.
    const b = await writeBackupFile(opened.sqlite, backupsDir(), "before_update");
    log.info("starter data cleared", clearStarterData(opened.db), "backup", b.path);
  }
  return opened;
}

async function start() {
  hardenSessions();
  const appearance = readAppearance(appearanceFile());
  applyNativeTheme(appearance);
  const { sqlite, db, integrity } = await openData();
  serveImages(db);
  const backups = new BackupRunner(sqlite, db);
  const support = new SupportSync(db, () => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(CH.evDataChanged)));
  const updates = new UpdateService(backups, (s) => BrowserWindow.getAllWindows().forEach((w) => w.webContents.send(CH.evUpdate, s)));
  const customerScreen = new CustomerScreen({
    load: (w) => (DEV_URL ? void w.loadURL(`${DEV_URL}/customer.html`) : void w.loadFile(CUSTOMER_FILE)),
    main: () => win,
    icon: join(resourcesRoot(), "build", "icon.png"),
    background: () => (appearanceState(readAppearance(appearanceFile())).dark ? PAGE_BG.dark : PAGE_BG.light),
    onChange: () => win?.webContents.send(CH.evDataChanged),
  });
  registerIpc({ sqlite, db, integrity, isTrustedUrl, isCustomerUrl, backups, support, updates, customerScreen, window: () => win });
  createWindow();
  backups.start();
  // Smoke runs and tests never talk to the real support or update services.
  if (process.env["SURGICOZ_SMOKE"] || process.env["SURGICOZ_OFFLINE"]) {
    support.offline = true;
  } else {
    support.start();
    updates.start();
  }
  log.info(`SURGICOZ ${app.getVersion()} started, data file ${dataFile()}`);
}

function createWindow() {
  const dark = appearanceState(readAppearance(appearanceFile())).dark;
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1280,
    minHeight: 720,
    show: false,
    title: "SURGICOZ",
    backgroundColor: dark ? PAGE_BG.dark : PAGE_BG.light,
    autoHideMenuBar: true,
    icon: join(resourcesRoot(), "build", "icon.png"),
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
    },
  });
  win.removeMenu();
  win.once("ready-to-show", () => {
    win?.maximize();
    win?.show();
  });
  // Development smoke check: SURGICOZ_SMOKE=<file.png>#<route> saves a screenshot and quits.
  const smoke = !app.isPackaged ? process.env["SURGICOZ_SMOKE"] : undefined;
  if (smoke) {
    const [file, route = ""] = smoke.split("#");
    win.webContents.once("did-finish-load", async () => {
      // SURGICOZ_SMOKE_JS: an async expression run first in the page; a string result is the route.
      const js = process.env["SURGICOZ_SMOKE_JS"];
      const made = js ? await win?.webContents.executeJavaScript(`(async () => (${js}))()`) : null;
      const to = typeof made === "string" ? made : route;
      if (to) await win?.webContents.executeJavaScript(`location.hash = ${JSON.stringify("#/" + to)}`);
      await new Promise((r) => setTimeout(r, 2500));
      const img = await win!.webContents.capturePage();
      writeFileSync(file, img.toPNG());
      app.quit();
    });
  }
  // Closing the app's window closes the customer screen too (and so quits).
  win.on("closed", () => {
    win = null;
    BrowserWindow.getAllWindows().forEach((w) => w.close());
  });
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(RENDERER_FILE);
}

function serveImages(db: Db) {
  const ID = /^[0-9a-f-]{36}$/i;
  protocol.handle(IMG_SCHEME, (req) => {
    const u = new URL(req.url);
    const [, id, size] = u.pathname.split("/");
    if (u.hostname !== "product" || !ID.test(id ?? "") || (size !== "thumb" && size !== "large")) return new Response(null, { status: 404 });
    const bytes = productImage(db, id!, size);
    if (!bytes) return new Response(null, { status: 404 });
    return new Response(new Uint8Array(bytes), { headers: { "content-type": "image/webp", "cache-control": "no-store" } });
  });
}

function hardenSessions() {
  // No camera, microphone, location, notifications…: the app needs none of them.
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
}

app.on("web-contents-created", (_e, contents) => {
  contents.on("will-navigate", (e, url) => {
    if (!isAppPage(url)) e.preventDefault();
  });
  contents.on("will-redirect", (e, url) => {
    if (!isAppPage(url)) e.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (e) => e.preventDefault());
});

app.on("window-all-closed", () => app.quit());
