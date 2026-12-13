/**
 * Updates (brief §10): electron-updater from GitHub Releases. Checks once a day when
 * online and downloads in the background; never blocks the app, and an offline check
 * just waits for the next turn. When an update is ready the screens ask "Restart to
 * update?", but only when no bill is open. Installing takes a before_update backup first.
 * A copy installed from a USB drive works the same way: it simply finds no newer release.
 */
import { app } from "electron";
import log from "electron-log/main";
import type { UpdateState } from "@shared/api";
import type { BackupRunner } from "./backup-runner";

const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_CHECK_MS = 60 * 1000;

type Updater = typeof import("electron-updater").autoUpdater;

export class UpdateService {
  private state: UpdateState = { status: app.isPackaged ? "idle" : "dev", version: null, checkedAt: null };
  private updater: Updater | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private backups: BackupRunner,
    private onChange: (s: UpdateState) => void,
  ) {}

  get(): UpdateState {
    return this.state;
  }

  private set(s: Partial<UpdateState>) {
    this.state = { ...this.state, ...s };
    this.onChange(this.state);
  }

  private async load(): Promise<Updater> {
    if (this.updater) return this.updater;
    const { autoUpdater } = await import("electron-updater");
    autoUpdater.logger = log;
    autoUpdater.autoDownload = true;
    // Installing only when the owner says so, after a before_update backup (asked at every start).
    autoUpdater.autoInstallOnAppQuit = false;
    autoUpdater.on("checking-for-update", () => this.set({ status: "checking" }));
    autoUpdater.on("update-not-available", () => this.set({ status: "none", checkedAt: new Date().toISOString() }));
    autoUpdater.on("update-available", (i) => this.set({ status: "downloading", version: i.version, checkedAt: new Date().toISOString() }));
    autoUpdater.on("update-downloaded", (i) => this.set({ status: "ready", version: i.version }));
    autoUpdater.on("error", (e) => {
      // Usually just offline: say nothing to the owner, try again tomorrow.
      log.warn("update check failed", e?.message ?? e);
      if (this.state.status !== "ready") this.set({ status: "error" });
    });
    this.updater = autoUpdater;
    return autoUpdater;
  }

  start() {
    if (!app.isPackaged) return;
    setTimeout(() => void this.check(), FIRST_CHECK_MS);
    this.timer = setInterval(() => void this.check(), DAY_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  async check(): Promise<UpdateState> {
    if (!app.isPackaged || this.state.status === "ready" || this.state.status === "downloading") return this.state;
    try {
      const u = await this.load();
      await u.checkForUpdates();
    } catch (e) {
      log.warn("update check failed", e);
      this.set({ status: "error" });
    }
    return this.state;
  }

  /** Backs up, then quits and installs. The installer restarts the app. */
  async install() {
    if (this.state.status !== "ready" || !this.updater) return;
    const b = await this.backups.run("before_update");
    log.info("before_update backup", b.path);
    // Quit at once: the installer is waiting for the app to close.
    this.backups.skipQuitBackup();
    this.updater.quitAndInstall(false, true);
  }
}
