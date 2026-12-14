/**
 * Background support sync (brief §6.14): on start, every 10 minutes, and right after the
 * owner sends something. It POSTs pending questions and messages to the SURGICOZ web app
 * and pulls replies. Failures are silent and simply retried next time.
 */
import log from "electron-log/main";
import type { Db } from "./db/client";
import * as t from "./db/schema";
import { machineId } from "./licence";
import { applySync, buildSync } from "./services/support";
import { SyncResponse } from "@shared/support";

/** The support service; SURGICOZ_SUPPORT_URL overrides it (development, staging). */
export const SUPPORT_URL = (process.env["SURGICOZ_SUPPORT_URL"] || "https://surgicoz.vercel.app").replace(/\/+$/, "");
const EVERY_MS = 10 * 60_000;

export type SyncOutcome = "skipped" | "offline" | "refused" | "done";

export class SupportSync {
  private timer: NodeJS.Timeout | null = null;
  private soon: NodeJS.Timeout | null = null;
  private running: Promise<SyncOutcome> | null = null;
  /** Tests, smoke runs and the demo: never talk to the real support service. */
  offline = false;

  constructor(
    private db: Db,
    private onChanged: () => void,
    private fetcher: typeof fetch = fetch,
    private url = SUPPORT_URL,
  ) {}

  start() {
    this.kick(3_000);
    this.timer = setInterval(() => void this.run(), EVERY_MS);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    if (this.soon) clearTimeout(this.soon);
  }

  /** Runs shortly (after a send, so several quick sends go together). */
  kick(delay = 800) {
    if (this.offline) return;
    if (this.soon) clearTimeout(this.soon);
    this.soon = setTimeout(() => void this.run(), delay);
  }

  run(): Promise<SyncOutcome> {
    if (this.offline) return Promise.resolve("offline");
    this.running ??= this.once().finally(() => (this.running = null));
    return this.running;
  }

  private async once(): Promise<SyncOutcome> {
    const s = this.db.select({ business: t.settings.licenceBusiness, key: t.settings.licenceKey }).from(t.settings).get();
    if (!s?.key) return "skipped"; // no licence yet: questions wait on this PC
    const { req, snapshot } = buildSync(this.db, { machineId: machineId(), business: s.business, key: s.key });
    let res: Response;
    try {
      res = await this.fetcher(`${this.url}/api/desktop/support/sync`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(req),
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      return "offline";
    }
    if (!res.ok) {
      log.info(`support sync: HTTP ${res.status}`);
      return "refused";
    }
    try {
      const body = SyncResponse.parse(await res.json());
      const sent = req.push.tickets.length > 0;
      const added = this.db.transaction((tx) => applySync(tx, snapshot, body));
      if (sent || added) this.onChanged();
      return "done";
    } catch (e) {
      log.warn("support sync: bad reply", e);
      return "refused";
    }
  }
}
