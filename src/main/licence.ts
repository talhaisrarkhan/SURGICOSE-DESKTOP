/**
 * The licence (brief §6.15): an Ed25519 signature of the PC's machine ID and the business
 * name, checked with the public key built into the app. The private key never enters the
 * repo; scripts/make-licence.ts signs with it from a file outside.
 *
 * The same message format is used by the web app's /api/desktop/support/sync, which checks
 * the licence with the same public key before it accepts support questions.
 */
import { checkLicence, formatMachineId, LICENCE_PUBLIC_KEY, licenceMessage } from "./licence-core";
import { eq } from "drizzle-orm";
import { app } from "electron";
import { machineIdSync } from "node-machine-id";
import { UserError } from "@shared/errors";
import type { DbOrTx, Tx } from "./db/client";
import { settings } from "./db/schema";
import { audit } from "./services/audit";

export { LICENCE_PUBLIC_KEY, licenceMessage, checkLicence };

let cached: string | null = null;
/**
 * This PC's ID: a hash of the OS machine ID (already hashed by node-machine-id), shortened
 * and grouped so it can be read out over the phone: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX.
 * SURGICOZ_MACHINE_ID overrides it in development and tests only: the installed app ignores
 * it, so one licence key can't be reused on another PC by setting it.
 */
export function machineId(): string {
  if (cached) return cached;
  const raw = (!app?.isPackaged && process.env["SURGICOZ_MACHINE_ID"]) || machineIdSync();
  cached = formatMachineId(raw);
  return cached;
}

/* ------------------------------------------------------------ the saved licence */

export type LicenceStatus = { machineId: string; business: string; hasKey: boolean; valid: boolean };

/** Built-in key; outside the installed app, SURGICOZ_LICENCE_PUBLIC_KEY may replace it (tests). */
export const licencePublicKey = (packaged: boolean) => (!packaged && process.env["SURGICOZ_LICENCE_PUBLIC_KEY"]) || LICENCE_PUBLIC_KEY;

export function readLicence(db: DbOrTx, machine: string, publicKey: string): LicenceStatus {
  const s = db.select({ business: settings.licenceBusiness, key: settings.licenceKey, name: settings.businessName }).from(settings).get();
  const business = s?.business || s?.name || "";
  const key = s?.key ?? "";
  return { machineId: machine, business, hasKey: !!key, valid: !!key && checkLicence(machine, business, key, publicKey) };
}

/** Saves a key only if it is right for this PC and business name. */
export function saveLicence(tx: Tx, machine: string, publicKey: string, business: string, key: string): LicenceStatus {
  const name = business.trim();
  const k = key.replace(/\s+/g, "");
  if (!checkLicence(machine, name, k, publicKey))
    throw new UserError("That key does not match this PC and business name. Check the business name is written exactly as on the licence, and copy the key again.", "key");
  tx.update(settings).set({ licenceBusiness: name, licenceKey: k }).where(eq(settings.id, 1)).run();
  audit(tx, { action: "licence.save", entity: "settings", entityId: "1", after: { business: name, machineId: machine } });
  return { machineId: machine, business: name, hasKey: true, valid: true };
}

export const READ_ONLY_MESSAGE = "SURGICOZ is read-only until the licence key is entered (Help → Licence). Your data is safe and backups still work.";

/** Read-only mode (§6.15): everything opens, nothing new is saved. */
export function requireLicence(status: Pick<LicenceStatus, "valid">) {
  if (!status.valid) throw new UserError(READ_ONLY_MESSAGE);
}
