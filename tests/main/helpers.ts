import { resolve } from "node:path";
import { openDatabase } from "@main/db/client";
import { seedFirstRun } from "@main/services/seed";

export const ROOT = resolve(__dirname, "../..");
export const MIGRATIONS = resolve(ROOT, "drizzle");

/** A fresh in-memory database with every migration applied. */
export const freshDb = () => openDatabase(":memory:", MIGRATIONS);

/** A fresh in-memory database seeded with the client's 8 Dec bills and photos. */
export async function seededDb() {
  const o = freshDb();
  const summary = await seedFirstRun(o.db, ROOT, "full");
  return { ...o, summary };
}
