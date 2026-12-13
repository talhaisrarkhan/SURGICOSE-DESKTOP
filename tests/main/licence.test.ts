import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import * as t from "@main/db/schema";
import { licenceMessage, licencePublicKey, LICENCE_PUBLIC_KEY, readLicence, requireLicence, saveLicence } from "@main/licence";
import { freeName, logFiles, newestBackup, supportZip } from "@main/services/support-export";
import { seededDb } from "./helpers";

// A throwaway key pair: the real private key never comes near the repo.
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const PUB = publicKey.export({ type: "spki", format: "der" }).toString("base64");
const keyFor = (pc: string, business: string) => sign(null, Buffer.from(licenceMessage(pc, business)), privateKey).toString("base64url");

describe("licence and read-only mode (§6.15)", () => {
  it("starts read-only, refuses a wrong key without saving it, accepts the right one", async () => {
    const { db } = await seededDb();
    const none = readLicence(db, "PC-1", PUB);
    expect(none).toMatchObject({ hasKey: false, valid: false, business: "Sajjad Surgical Supply" });
    expect(() => requireLicence(none)).toThrow(/read-only/);

    // A key for another PC, or for another business name, is refused and not stored.
    expect(() => db.transaction((tx) => saveLicence(tx, "PC-1", PUB, "Sajjad Surgical Supply", keyFor("PC-2", "Sajjad Surgical Supply")))).toThrow(/does not match/);
    expect(() => db.transaction((tx) => saveLicence(tx, "PC-1", PUB, "Other Shop", keyFor("PC-1", "Sajjad Surgical Supply")))).toThrow(/does not match/);
    expect(db.select().from(t.settings).get()!.licenceKey).toBe("");

    // Pasted with a line break in the middle: still fine.
    const k = keyFor("PC-1", "Sajjad Surgical Supply");
    const ok = db.transaction((tx) => saveLicence(tx, "PC-1", PUB, " Sajjad Surgical Supply ", `${k.slice(0, 40)}\n${k.slice(40)}`));
    expect(ok.valid).toBe(true);
    expect(() => requireLicence(ok)).not.toThrow();
    expect(readLicence(db, "PC-1", PUB)).toMatchObject({ valid: true, business: "Sajjad Surgical Supply" });

    // The data file moved to another PC: read-only again, nothing lost.
    expect(readLicence(db, "PC-9", PUB)).toMatchObject({ hasKey: true, valid: false });
    // The audit log records the change.
    expect(db.select().from(t.auditLog).all().some((a) => a.action === "licence.save")).toBe(true);
  });

  it("uses the built-in public key in the installed app, whatever the environment says", () => {
    process.env["SURGICOZ_LICENCE_PUBLIC_KEY"] = PUB;
    expect(licencePublicKey(true)).toBe(LICENCE_PUBLIC_KEY);
    expect(licencePublicKey(false)).toBe(PUB);
    delete process.env["SURGICOZ_LICENCE_PUBLIC_KEY"];
    expect(licencePublicKey(false)).toBe(LICENCE_PUBLIC_KEY);
  });
});

describe("Help → Support export", () => {
  it("zips the newest backup, the logs and a note", () => {
    const dir = mkdtempSync(join(tmpdir(), "surgicoz-export-"));
    const backups = join(dir, "backups");
    const logs = join(dir, "logs");
    for (const d of [backups, logs]) mkdirSync(d);
    writeFileSync(join(backups, "SURGICOZ-old.db"), "old");
    writeFileSync(join(backups, "SURGICOZ-new.db"), "new");
    writeFileSync(join(backups, "notes.txt"), "not a backup");
    utimesSync(join(backups, "SURGICOZ-old.db"), new Date("2026-01-01"), new Date("2026-01-01"));
    writeFileSync(join(logs, "main.log"), "started");
    writeFileSync(join(logs, "main.old.log"), "older");

    const newest = newestBackup(backups);
    expect(newest).toBe(join(backups, "SURGICOZ-new.db"));
    expect(newestBackup(join(dir, "missing"))).toBeNull();

    const zip = unzipSync(supportZip({ backup: newest, logs: logFiles(logs), about: { "SURGICOZ version": "1.2.3" } }));
    expect(Object.keys(zip).sort()).toEqual(["about.txt", "backup/SURGICOZ-new.db", "logs/main.log", "logs/main.old.log"]);
    expect(new TextDecoder().decode(zip["backup/SURGICOZ-new.db"])).toBe("new");
    expect(new TextDecoder().decode(zip["about.txt"])).toContain("SURGICOZ version: 1.2.3");

    // Never overwrites an earlier export on the Desktop.
    expect(freeName(dir, "SURGICOZ support 2026-12-13")).toBe("SURGICOZ support 2026-12-13.zip");
    writeFileSync(join(dir, "SURGICOZ support 2026-12-13.zip"), "");
    expect(freeName(dir, "SURGICOZ support 2026-12-13")).toBe("SURGICOZ support 2026-12-13 (2).zip");
    rmSync(dir, { recursive: true, force: true });
  });
});
