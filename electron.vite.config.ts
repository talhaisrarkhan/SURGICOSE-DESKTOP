import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import type { Plugin } from "vite";

/**
 * Strict Content Security Policy in the built app: only our own files, no inline scripts,
 * no network. The dev server needs inline scripts (React refresh) and a websocket.
 */
const CSP_BUILD = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: surgicoz-img:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";
const CSP_DEV = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: surgicoz-img:; font-src 'self' data:; connect-src 'self' ws: http://localhost:*; object-src 'none'; base-uri 'none'";
const csp = (): Plugin => ({
  name: "surgicoz-csp",
  transformIndexHtml: (html, ctx) => html.replace("%CSP%", ctx.server ? CSP_DEV : CSP_BUILD),
});

const shared = { "@shared": resolve(__dirname, "src/shared") };

export default defineConfig({
  main: {
    resolve: { alias: shared },
  },
  preload: {
    resolve: { alias: shared },
    // Sandboxed preloads can't require node_modules: bundle everything into one file.
    build: {
      externalizeDeps: false,
      isolatedEntries: true,
      rollupOptions: { input: { index: resolve(__dirname, "src/preload/index.ts"), customer: resolve(__dirname, "src/preload/customer.ts") } },
    },
  },
  renderer: {
    resolve: { alias: { ...shared, "@renderer": resolve(__dirname, "src/renderer/src") } },
    plugins: [react(), tailwindcss(), csp()],
    // Two pages: the app, and the customer screen (a separate window with its own preload).
    build: { rollupOptions: { input: { index: resolve(__dirname, "src/renderer/index.html"), customer: resolve(__dirname, "src/renderer/customer.html") } } },
  },
});
