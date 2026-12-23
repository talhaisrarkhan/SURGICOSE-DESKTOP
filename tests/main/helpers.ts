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
const open: ReturnType<typeof openDatabase>[] = [];
afterAll(() => {
  // Windows can't delete a file that is still open.
  for (const o of open) if (o.sqlite.open) o.sqlite.close();
  rmSync(DIR, { recursive: true, force: true });
});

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
  const copy = join(DIR, `${open.length}.db`);
  copyFileSync(seeded.file, copy);
  const o = openDatabase(copy, MIGRATIONS);
  open.push(o);
  return { ...o, summary: seeded.summary };
}
