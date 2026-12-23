import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll } from "vitest";
import { openDatabase } from "@main/db/client";
import { seedFirstRun, type SeedSummary } from "@main/services/seed";

export const ROOT = resolve(__dirname, "../..");
export const MIGRATIONS = resolve(ROOT, "drizzle");

/** A fresh in-memory database with every migration applied. */
export const freshDb = () => openDatabase(":memory:", MIGRATIONS);

const DIR = mkdtempSync(join(tmpdir(), "surgicoz-test-"));
let copies = 0;
afterAll(() => rmSync(DIR, { recursive: true, force: true }));

let seeded: { file: string; summary: SeedSummary } | null = null;

/**
 * A fresh database seeded with the client's 8 Dec bills and photos. Reading the photos is slow,
 * so each test file seeds once and every test gets its own copy.
 */
export async function seededDb() {
  if (!seeded) {
    const o = freshDb();
    const summary = await seedFirstRun(o.db, ROOT, "full");
    const file = join(DIR, "seeded.db");
    writeFileSync(file, o.sqlite.serialize());
    o.sqlite.close();
    seeded = { file, summary };
  }
  const copy = join(DIR, `${++copies}.db`);
  copyFileSync(seeded.file, copy);
  return { ...openDatabase(copy, MIGRATIONS), summary: seeded.summary };
}
