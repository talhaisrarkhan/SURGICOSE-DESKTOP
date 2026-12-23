/**
 * When backups happen (§6.13): when the app starts, every 3 hours while it is open, and
 * when it closes. Also before a restore and before migrations (see index.ts). Backups run
 * one at a time. A failed automatic backup is logged and retried at the next turn; it
 * never stops the shop from working.
 */
import { app } from "electron";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import log from "electron-log/main";
import { eq } from "drizzle-orm";
import type Database from "better-sqlite3";
import type { Db } from "./db/client";
import { settings } from "./db/schema";
import { backupsDir, dataFile, restoredMarker, restoreStaging } from "./paths";
import { audit } from "./services/audit";
import { backupStatus, installRestore, keepPcSettings, makeBackup, reconcileBackups, type BackupKind, type Places } from "./services/backup";

const EVERY_MS = 3 * 60 * 60 * 1000;

export class BackupRunner {
  private chain: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  private closing = false;
  private quitBackupDone = false;
  private restoring = false;

  constructor(
    private sqlite: Database.Database,
    private db: Db,
  ) {}

  places(): Places {
    const s = this.db.select({ f: settings.backupFolder2 }).from(settings).where(eq(settings.id, 1)).get();
    return { primary: backupsDir(), secondary: s?.f || null };
  }

  status() {
    return backupStatus(this.db, this.places());
  }

  /** Queues one backup; backups never overlap. */
  run(kind: BackupKind) {
    const job = this.chain.then(() => makeBackup(this.sqlite, this.db, this.places(), kind, (m, e) => log.warn(m, e)));
    this.chain = job.catch(() => undefined);
    return job;
  }

  private auto() {
    if (this.closing) return Promise.resolve();
    return this.run("auto").then(
      (r) => log.info("auto backup", r.path, r.secondary),
      (e) => log.error("auto backup failed", e),
    );
  }

  /** Start-up: tidy the backups list, note a finished restore, back up, then every 3 hours. */
  start() {
    try {
      reconcileBackups(this.db, this.places());
    } catch (e) {
      log.warn("reconcile backups failed", e);
    }
    this.noteRestore();
    void this.auto();
    this.timer = setInterval(() => void this.auto(), EVERY_MS);
    app.on("before-quit", (e) => {
      if (this.quitBackupDone || this.restoring) return;
      e.preventDefault();
      this.quitBackupDone = true;
      void this.auto().finally(() => {
        this.closing = true;
        this.stop();
        app.quit();
      });
    });
    app.on("will-quit", () => {
      this.stop();
      if (this.sqlite.open) this.sqlite.close();
    });
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** An update is about to install: its before_update backup replaces the closing one. */
  skipQuitBackup() {
    this.quitBackupDone = true;
    this.closing = true;
    this.stop();
  }

  /**
   * Restore: back up what is there now, close the database, put the checked file in its
   * place and restart. If the safety backup fails, nothing is replaced.
   */
  async restore(source: string) {
    const safety = await this.run("before_restore");
    this.restoring = true;
    this.closing = true;
    this.stop();
    audit(this.db, { action: "backup.restore", entity: "backup", after: { from: source, safetyBackup: safety.path } });
    await this.chain;
    keepPcSettings(this.sqlite, restoreStaging());
    this.sqlite.close();
    installRestore(restoreStaging(), dataFile());
    writeFileSync(restoredMarker(), JSON.stringify({ from: source, safetyBackup: safety.path, at: new Date().toISOString() }));
    log.info("restored", source, "safety backup", safety.path);
    // The Playwright suite starts the app again itself.
    if (app.isPackaged || !process.env["SURGICOZ_NO_RELAUNCH"]) app.relaunch();
    app.exit(0);
  }

  /** After a restart from a restore, write it into the restored file's own audit log. */
  private noteRestore() {
    const f = restoredMarker();
    if (!existsSync(f)) return;
    try {
      audit(this.db, { action: "backup.restored", entity: "backup", after: JSON.parse(readFileSync(f, "utf8")) });
    } catch (e) {
      log.warn("could not note restore", e);
    }
    rmSync(f, { force: true });
  }
}
