import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Run with `pnpm test`: vitest runs inside Electron's Node (ELECTRON_RUN_AS_NODE), so the
// native modules (better-sqlite3, sharp) are the same builds the app uses.
export default defineConfig({
  resolve: { alias: { "@shared": resolve(__dirname, "src/shared"), "@main": resolve(__dirname, "src/main") } },
  test: { include: ["tests/unit/**/*.test.ts", "tests/main/**/*.test.ts"], environment: "node", pool: "forks", testTimeout: 30000, hookTimeout: 30000 },
});
