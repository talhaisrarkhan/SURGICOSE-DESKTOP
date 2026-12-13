/**
 * Makes a licence key for one PC (brief §6.15).
 *
 *   pnpm make-licence <MACHINE-ID> "<Business name>"
 *
 * Signs with the PRIVATE key from a file OUTSIDE this repo: ~/.surgicoz/licence-private.pem,
 * or the file named in SURGICOZ_LICENCE_PRIVATE_KEY. Never copy that file into the repo.
 *
 *   pnpm make-licence --new-key-pair
 *
 * makes a new key pair in ~/.surgicoz (refuses to overwrite one) and prints the public key
 * to put in src/main/licence.ts (LICENCE_PUBLIC_KEY) and in the web app's
 * DESKTOP_LICENCE_PUBLIC_KEY. Keys made with the old pair stop working, so only do this
 * before any licence is sold, or if the private key has leaked.
 */
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { checkLicence, LICENCE_PUBLIC_KEY, licenceMessage } from "../src/main/licence-core";

const keyFile = process.env["SURGICOZ_LICENCE_PRIVATE_KEY"] || join(homedir(), ".surgicoz", "licence-private.pem");
const args = process.argv.slice(2);

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

if (resolve(keyFile).startsWith(resolve(__dirname, ".."))) fail(`Refusing: the private key file ${keyFile} is inside the repo. Keep it outside.`);

if (args[0] === "--new-key-pair") {
  if (existsSync(keyFile)) fail(`${keyFile} already exists. Move it away first if you really want a new pair.`);
  mkdirSync(join(keyFile, ".."), { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  writeFileSync(keyFile, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
  chmodSync(keyFile, 0o600);
  const pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  console.log(`Private key written to ${keyFile} (keep it safe, never commit it).`);
  console.log(`Public key (put in src/main/licence.ts and the web app's DESKTOP_LICENCE_PUBLIC_KEY):\n${pub}`);
  process.exit(0);
}

const [machineId, business] = args;
if (!machineId || !business?.trim()) fail('Usage: pnpm make-licence <MACHINE-ID> "<Business name>"   (or --new-key-pair)');
if (!/^([0-9A-F]{4}-){7}[0-9A-F]{4}$/.test(machineId)) console.warn(`Note: "${machineId}" doesn't look like a SURGICOZ machine ID (XXXX-XXXX-… 8 groups). Signing anyway.`);
if (!existsSync(keyFile)) fail(`No private key at ${keyFile}. Set SURGICOZ_LICENCE_PRIVATE_KEY, or run with --new-key-pair.`);

const privateKey = createPrivateKey(readFileSync(keyFile));
const pub = createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
const key = sign(null, Buffer.from(licenceMessage(machineId, business)), privateKey).toString("base64url");
if (pub !== LICENCE_PUBLIC_KEY) console.warn("Warning: this private key does not match the public key built into the app. The app will refuse this licence.");
else if (!checkLicence(machineId, business, key)) fail("The key did not verify. Nothing printed.");

console.log(`Machine ID:    ${machineId}`);
console.log(`Business name: ${business.trim()}`);
console.log(`Licence key:   ${key}`);
