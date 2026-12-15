# 04 · Development guide

Version 1.0 · 15 Dec 2026 · Phase 4 (Development)

The quick start and command list are in the root [README](../../README.md); coding rules and the pull request process are in [CONTRIBUTING](../../CONTRIBUTING.md). This page ties them together.

## 1. Repository structure

```
surgicoz-app/
  src/
    main/                Electron main process: the only code that touches SQLite
      index.ts           start-up, windows, CSP, navigation guards
      ipc.ts             every IPC handler (validation, licence, transaction, refresh)
      db/                client.ts (pragmas, migrations), schema.ts (Drizzle)
      services/          business logic, one file per module (sales, customers, purchases, …)
      backup-runner.ts, updater.ts, support-sync.ts, licence*.ts, customer-screen.ts
    preload/             index.ts (window.api), customer.ts (window.kiosk)
    renderer/            index.html + customer.html; src/ React screens, components, lib
    shared/              pure TypeScript used on both sides: api.ts (contract), schemas.ts (Zod),
                         money, dates, stock, sale, report, code128, whatsapp, pricelist, warranty
  drizzle/               SQL migrations + snapshots (applied at start-up)
  tests/
    unit/                pure functions (Vitest)
    main/                services against a seeded in-memory SQLite (Vitest under Electron)
    e2e/                 Playwright driving the built Electron app on the demo database
  scripts/               make-licence.ts, seed-demo.ts, demo-data.ts
  assets/catalog/        example product photos (bundled)
  build/                 icon
  docs/                  brief, install guide, user guide, prototype, seed data, project docs
  .github/workflows/     ci.yml, release.yml
```

There is no monorepo: one app, one package. Code shared with the SURGICOZ web app was ported (Brief §2.1), not linked.

## 2. Setting up a development machine
1. Node 22.12+ and pnpm 9 (`corepack enable`), Git.
2. `pnpm install` (also prepares native modules for Electron).
3. `pnpm dev` to run with hot reload against your own data folder (`%APPDATA%\SURGICOZ` or `~/.config/SURGICOZ`). Use `SURGICOZ_USER_DATA=<folder>` to keep it separate.
4. `pnpm seed:demo` then `pnpm demo` to try the app with 60 days of fake data.
5. Linux notes: tests run inside Electron's Node (`ELECTRON_RUN_AS_NODE=1`); `pnpm dist` needs Wine, so use `pnpm dist:dir` locally and let CI build the installer.

## 3. Environment variables
The app reads only the process environment; there is no `.env` loading. See [.env.example](../../.env.example).

| Variable | Used for | Honoured in the installed app? |
|---|---|---|
| `SURGICOZ_USER_DATA` | Data folder (demo, tests) | Yes |
| `SURGICOZ_BACKUPS_DIR` | Backup folder (tests) | Yes |
| `SURGICOZ_OFFLINE` | Turn off support sync (demo, tests) | Yes |
| `SURGICOZ_SUPPORT_URL` | Support service base URL (staging) | Yes |
| `SURGICOZ_MACHINE_ID` | Fixed machine ID (tests) | **Yes — should not be** (see [03e](03e-security.md) §8) |
| `SURGICOZ_LICENCE_PUBLIC_KEY` | Test key pair | No |
| `SURGICOZ_LICENCE_PRIVATE_KEY` | Path to the private key for `make-licence` | Developer only |
| `SURGICOZ_NO_RELAUNCH` | Don't relaunch after restore (tests) | No |
| `SURGICOZ_SMOKE`, `SURGICOZ_SMOKE_JS` | Screenshot smoke check | No |

## 4. Coding standards (summary)
- TypeScript `strict`; ESLint (typescript-eslint, react-hooks) must be clean; `pnpm typecheck` must pass.
- **The rules in Brief §3 are law:** money in paisa; one transaction per action; stock only through `moveStock`; never hard-delete financial rows; Zod in main; audit rows; refresh after writes.
- Services take a transaction (`tx`) and are synchronous; `ipc.ts` opens the transaction.
- Errors meant for the owner are `UserError(message, field?)`; anything else is logged and shown as a generic "nothing was saved" message.
- UI text: English only, plain words, `Rs 12,345`, `13 Dec 2026`. Labels on every input. No emoji.
- Comments explain *why* and cite the brief (`§6.4`).
- New IPC call checklist: [03d](03d-api.md) §5. Schema change: [03c](03c-database.md) §7.

## 5. Git workflow
- `master` is production: every commit on it must pass CI.
- Small fixes may go straight to `master` when CI is green locally; larger work goes on a branch `feature/<req-id>-short-name` (e.g. `feature/SET-008-pin-lock`) or `fix/<issue>-short-name`, merged by pull request.
- Commit messages: a short summary line (`Milestone 11: …`, `Bills: …`, `Tests: …`, `Release: …`), a blank line, then why. AI-assisted commits carry a `Co-Authored-By` line.
- Releases are tags `vX.Y.Z` on `master` ([06](06-deployment.md) §3).
- Pull requests use [.github/pull_request_template.md](../../.github/pull_request_template.md).

## 6. Definition of Done
- [ ] Meets the requirement's acceptance criteria (IDs in [01](01-requirements.md)).
- [ ] Unit/service tests for every money or stock rule touched; an e2e test for a new main flow.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm test:e2e` all pass (CI green on Windows).
- [ ] Migration generated and committed if the schema changed.
- [ ] Brief/requirements, USER_GUIDE and this documentation updated if behaviour changed; CHANGELOG entry.
- [ ] Checked on screen (and in print, for bills and reports), light and dark.
- [ ] No secrets or personal data in the diff.

## 7. Build order used
1. Foundation, security, IPC, database, seed (M1), then backups (M2): protect data before entering any.
2. Inventory and purchases (M3–M4), so there is stock to sell.
3. Sales and customers (M5–M6), trace (M7), reports (M8).
4. Support, licence, updates, release (M9–M10).
5. Change requests (M11, warranty).

---
Change log: 1.0 (15 Dec 2026) first version.
