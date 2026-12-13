# SURGICOZ Desktop

Offline Windows POS and inventory app for Sajjad Surgical Supply. Electron + React + SQLite.
The full brief is in [docs/DESKTOP_BRIEF.md](docs/DESKTOP_BRIEF.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app with hot reload |
| `pnpm test` | Unit and database tests (Vitest, run inside Electron's Node) |
| `pnpm typecheck` / `pnpm lint` | Type and lint checks |
| `pnpm db:generate --name <name>` | Make a migration after changing `src/main/db/schema.ts` |
| `pnpm dist` | Build `dist/SURGICOZ-Setup-<version>.exe` (Windows, or Linux with Wine) |
| `pnpm dist:dir` | Build the unpacked app only (works on Linux without Wine) |

Set `SURGICOZ_USER_DATA=<folder>` to run against a separate data folder instead of the real one.

## Layout

- `src/main`: the app logic (only place that touches SQLite). `db/schema.ts`, `services/*`, `ipc.ts`.
- `src/preload`: `window.api`, the typed bridge (contract in `src/shared/api.ts`).
- `src/renderer`: the screens (React, Tailwind v4, tokens in `src/renderer/src/styles.css`).
- `src/shared`: pure code used on both sides, ported from the web app (`money`, `dates`, `stock`, `sale`, `report`, `code128`, `whatsapp`).
- `drizzle/`: migrations, applied automatically at start-up.
- `docs/seed-data.json`, `assets/catalog/`: loaded into an empty database on first run.

## Notes

- sharp's `resize({ fit: "contain" })` and `extend()` segfault inside Electron on Linux, so thumbnails
  are composited onto a white canvas instead (`src/main/services/images.ts`).
- Code signing is off; see `electron-builder.yml`.
