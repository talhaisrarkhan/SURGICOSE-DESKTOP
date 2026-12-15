# SURGICOZ Desktop

Offline Windows POS and inventory app for Sajjad Surgical Supply. Electron + React + SQLite.
The full brief is in [docs/DESKTOP_BRIEF.md](docs/DESKTOP_BRIEF.md).

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Run the app with hot reload |
| `pnpm test` | Unit and database tests (Vitest, run inside Electron's Node) |
| `pnpm test:e2e` | Builds the app and runs the Playwright Electron suite on a copy of the demo database |
| `pnpm seed:demo [file]` | Makes a separate demo database with 60 days of fake bills (default `demo/surgicoz.db`). Never touches real data |
| `pnpm demo` | Opens the app on the demo database |
| `pnpm make-licence <MACHINE-ID> "<Business>"` | Prints a licence key for one PC (needs the private key, see below) |
| `pnpm typecheck` / `pnpm lint` | Type and lint checks |
| `pnpm db:generate --name <name>` | Make a migration after changing `src/main/db/schema.ts` |
| `pnpm dist` | Build `dist/SURGICOZ-Setup-<version>.exe` (Windows, or Linux with Wine) |
| `pnpm dist:dir` | Build the unpacked app only (works on Linux without Wine) |

Set `SURGICOZ_USER_DATA=<folder>` to run against a separate data folder instead of the real one.

## Licence keys

A key is an Ed25519 signature of the PC's machine ID and the business name. The app checks it with
the public key in `src/main/licence-core.ts`; the web app checks support syncs with the same key
(`DESKTOP_LICENCE_PUBLIC_KEY`). The **private key lives outside the repo** at
`~/.surgicoz/licence-private.pem` (or `SURGICOZ_LICENCE_PRIVATE_KEY`). Never commit it (`.gitignore`
blocks `*.pem`, and `make-licence` refuses a key file inside the repo). `pnpm make-licence --new-key-pair`
makes a new pair (it refuses to overwrite one); keys made with an old pair then stop working.

Without a valid key the app is read-only: everything opens, backups and support questions work, nothing
else saves.

## Releasing

1. Bump `version` in `package.json` and commit.
2. Add a [CHANGELOG](CHANGELOG.md) entry, then tag it: `git tag vX.Y.Z && git push origin master vX.Y.Z`.
3. `.github/workflows/release.yml` builds on Windows, runs the tests, and attaches
   `SURGICOZ-Setup-<version>.exe` and `latest.yml` to a GitHub Release. Installed copies find it within
   a day and offer "Restart to update?".

Install steps for a shop: [docs/INSTALL.md](docs/INSTALL.md). One-page guide for the owner: [docs/USER_GUIDE.md](docs/USER_GUIDE.md).

## Documentation

The full project documentation (charter, requirements, plan, design, architecture, database, API, security, testing, deployment runbook, handover and SLA) is in [docs/project/](docs/project/README.md). Changes per release: [CHANGELOG.md](CHANGELOG.md). How to contribute: [CONTRIBUTING.md](CONTRIBUTING.md).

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
