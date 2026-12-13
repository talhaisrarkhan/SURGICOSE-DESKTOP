/**
 * The licence (brief §6.15): an Ed25519 signature of the PC's machine ID and the business
 * name, checked with the public key built into the app. The private key never enters the
 * repo; scripts/make-licence.ts signs with it from a file outside.
 *
 * The same message format is used by the web app's /api/desktop/support/sync, which checks
 * the licence with the same public key before it accepts support questions.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { machineIdSync } from "node-machine-id";

/** SPKI DER, base64. */
export const LICENCE_PUBLIC_KEY = "MCowBQYDK2VwAyEAYPz5F/GreyfwW71wURu0WqXS//9xaLXMeN3jXb0HrHg=";

/** What is signed. Business names are trimmed; nothing else is changed. */
export const licenceMessage = (machineId: string, business: string) => `SURGICOZ-LICENCE-v1\n${machineId}\n${business.trim()}`;

/** True when `key` (base64url) is a valid signature for this PC and business. */
export function checkLicence(machineId: string, business: string, key: string, publicKey = LICENCE_PUBLIC_KEY): boolean {
  try {
    const sig = Buffer.from(key.trim(), "base64url");
    if (sig.length !== 64 || !business.trim()) return false;
    const pub = createPublicKey({ key: Buffer.from(publicKey, "base64"), format: "der", type: "spki" });
    return verify(null, Buffer.from(licenceMessage(machineId, business)), pub, sig);
  } catch {
    return false;
  }
}

let cached: string | null = null;
/**
 * This PC's ID: a hash of the OS machine ID (already hashed by node-machine-id), shortened
 * and grouped so it can be read out over the phone: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX.
 * SURGICOZ_MACHINE_ID overrides it in development and tests.
 */
export function machineId(): string {
  if (cached) return cached;
  const raw = process.env["SURGICOZ_MACHINE_ID"] || machineIdSync();
  const h = createHash("sha256").update(`surgicoz:${raw}`).digest("hex").slice(0, 32).toUpperCase();
  cached = h.match(/.{4}/g)!.join("-");
  return cached;
}
