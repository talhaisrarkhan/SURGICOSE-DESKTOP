import { execFileSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { DEMO_DB } from "./fixture";

/** A demo database made today (bills are dated relative to the day it was made). */
export default function setup() {
  const fresh = existsSync(DEMO_DB) && new Date(statSync(DEMO_DB).mtimeMs).toDateString() === new Date().toDateString();
  if (!fresh) execFileSync("pnpm", ["seed:demo", DEMO_DB], { stdio: "inherit", shell: process.platform === "win32" });
}
