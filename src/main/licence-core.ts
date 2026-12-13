/**
 * The licence check itself, with no app dependencies (scripts/make-licence.ts uses it too).
 * The web app's src/domain/desktop-sync.ts signs the same message: change both together.
 */
import { createHash, createPublicKey, verify } from "node:crypto";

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

/** The machine ID shown to the owner: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX from the raw OS ID. */
export function formatMachineId(raw: string): string {
  const h = createHash("sha256").update(`surgicoz:${raw}`).digest("hex").slice(0, 32).toUpperCase();
  return h.match(/.{4}/g)!.join("-");
}
