import { defineConfig } from "@playwright/test";

/**
 * The Electron suite (brief §11): `pnpm test:e2e` builds the app, makes the demo database
 * once, and drives the real app on a fresh copy of it for every test.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  timeout: 90_000,
  expect: { timeout: 10_000 },
  workers: process.env["CI"] ? 1 : 3,
  retries: process.env["CI"] ? 1 : 0,
  reporter: process.env["CI"] ? [["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
});
