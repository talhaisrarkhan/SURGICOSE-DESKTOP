# 03b · Software architecture document (SAD)

Version 1.0 · 15 Dec 2026 · Phase 3b (Design) · Status: reviewed by the tech lead

SURGICOZ Desktop is **not** the client–server system in the guide's example. It is a single offline Electron app: the screens and the logic run on the shop PC, and the database is one SQLite file next to them. Only three things ever use the network, and all fail quietly.

## 1. Context (C4 level 1)

```mermaid
flowchart LR
  owner([Owner / counter staff])
  cust([Customer at the counter])
  app[SURGICOZ Desktop<br/>on the shop PC]
  gh[(GitHub Releases<br/>installer + latest.yml)]
  web[SURGICOZ web app<br/>support inbox]
  wa[WhatsApp<br/>wa.me links]
  usb[(USB / cloud folder<br/>second backup copy)]
  printer[Printer / scanner]
  owner --> app
  cust -->|customer screen| app
  app -->|update check, HTTPS| gh
  app -->|support sync, HTTPS| web
  app -->|opens browser| wa
  app --> usb
  app <--> printer
```

## 2. Containers (C4 level 2)

```mermaid
flowchart TB
  subgraph PC[Shop PC · Windows 10/11]
    subgraph Electron[SURGICOZ.exe · Electron]
      R1[Main window renderer<br/>React 19 · index.html<br/>sandbox, no Node]
      R2[Customer screen renderer<br/>React · customer.html<br/>sandbox, no Node]
      P1[preload index.ts<br/>window.api]
      P2[preload customer.ts<br/>window.kiosk]
      M[Main process · Node<br/>ipc.ts → services/*<br/>Zod, licence, backups,<br/>updater, support sync]
    end
    DB[(surgicoz.db<br/>SQLite WAL)]
    BK[(Documents\SURGICOZ Backups<br/>+ second folder)]
    LOG[(logs · electron-log)]
  end
  R1 --> P1 -->|ipcRenderer.invoke| M
  R2 --> P2 -->|ipcRenderer.invoke| M
  M --> DB
  M --> BK
  M --> LOG
  M -.HTTPS.-> GH[(GitHub Releases)]
  M -.HTTPS.-> WEB[SURGICOZ web app]
```

| Container | Technology | Responsibility |
|---|---|---|
| Main window renderer | React 19, React Router (hash), TanStack Query, Tailwind v4 | All staff screens. No database or Node access. |
| Customer screen renderer | React, separate page and bundle | Product grid and order sending only. |
| Preloads | `contextBridge` | Expose exactly the typed API (`window.api`, `window.kiosk`). |
| Main process | Node (Electron 45), better-sqlite3, Drizzle, Zod, ExcelJS, sharp, electron-updater, electron-log | Every business rule, the database, files, printing, backups, licence, network. |
| SQLite file | `%APPDATA%\SURGICOZ\surgicoz.db` | The only copy of business data on the PC. |

## 3. Components (C4 level 3: inside the main process)

| Component | File(s) | Does |
|---|---|---|
| Entry and windows | `src/main/index.ts`, `customer-screen.ts` | Single instance, windows, CSP, navigation guards, start-up order |
| IPC layer | `src/main/ipc.ts` | Sender check, Zod parse, read-only check, transaction, audit, broadcast refresh |
| Database client | `src/main/db/client.ts`, `schema.ts` | Pragmas, integrity check, migrations, schema |
| Stock | `services/stock-moves.ts`, `stock-queries.ts` | `moveStock` (the only way stock changes), ledger |
| Sales | `services/sales.ts` | Bills, FEFO, returns, bill search |
| Customers | `services/customers.ts` | Balances, ageing, payments, statements |
| Purchases | `services/purchases.ts`, `suppliers.ts` | POs, receiving, payments, refunds, supplier returns |
| Inventory | `services/inventory.ts`, `images.ts` | Products, categories, batches, photos |
| Catalog | `services/catalog.ts` | Price lists, customer screen data, customer orders |
| Trace | `services/trace.ts` | Batch trace, labels |
| Reports | `services/reports.ts`, `report-excel.ts`, `dashboard.ts` | Reports, Excel, dashboard |
| Settings and audit | `services/settings.ts`, `audit.ts` | Settings, warranty, audit rows |
| Backups | `services/backup.ts`, `backup-runner.ts`, `export-all.ts` | Online backup, schedule, restore, export |
| Licence | `licence-core.ts`, `licence.ts` | Ed25519 check, machine ID |
| Support | `services/support.ts`, `support-sync.ts`, `support-export.ts` | Local tickets, HTTPS sync, export zip |
| Updates | `updater.ts` | electron-updater, daily check, backup before install |
| Shared (both sides) | `src/shared/*` | Types, Zod schemas, money, dates, FEFO, report maths, Code 128, WhatsApp text, warranty text |

## 4. Request lifecycle

```mermaid
sequenceDiagram
  participant S as Screen (React)
  participant P as preload (window.api)
  participant I as ipc.ts handle()
  participant Sv as service
  participant D as SQLite
  S->>P: api.sales.create(input)
  P->>I: invoke("sales:create", input)
  I->>I: sender page allowed? (app or customer page)
  I->>I: Zod parse (rule 7)
  I->>I: licence valid? (read-only blocks writes)
  I->>Sv: createSale(tx, input) in db.transaction
  Sv->>D: allocate number, FEFO, moveStock, lines, payment
  D-->>Sv: commit (or roll back everything)
  Sv-->>I: result
  I->>I: audit (inside the service), broadcast ev:data-changed
  I-->>P: { ok: true, data } or { ok: false, error, field }
  P-->>S: data, or throws ApiError (message shown as a toast)
```

Slow work (photo resize, Excel, PDF, backups) is async in the main process but never runs inside a database transaction.

## 5. Tech stack with reasons

| Layer | Choice | Alternatives | Why |
|---|---|---|---|
| Shell | Electron 45 + electron-vite | Tauri, .NET MAUI | Reuses the web app's React and TypeScript; reliable printing and PDF; mature updater |
| UI | React 19, TypeScript strict, Tailwind v4, TanStack Query, React Router | Vue, Svelte | Same as the web app; developer knows it |
| Database | SQLite (better-sqlite3), WAL | IndexedDB, PostgreSQL | One file, no server, synchronous transactions, online backup API |
| ORM | Drizzle + drizzle-kit | Prisma, Knex | Typed, light, SQLite migrations as plain SQL |
| Validation | Zod 4, shared by both sides | Joi | Same schemas for forms and the main process |
| Excel | ExcelJS | SheetJS | Formulas, styles, frozen panes |
| Images | sharp | Canvas | Fast WebP; note: `contain`/`extend` segfault in Electron on Linux, so composite instead |
| Updates | electron-updater + GitHub Releases | Squirrel, own server | Free, no server |
| Installer | electron-builder NSIS | MSI, Squirrel | Per-user install, shortcuts, folder choice |
| Tests | Vitest under Electron's Node, Playwright `_electron` | Jest | Native module built for Electron runs in tests too |
| CI/CD | GitHub Actions on windows-latest | — | Builds the real Windows installer |

## 6. Non-functional requirements → design decisions

| NFR | Decision |
|---|---|
| NFR-01 speed | Synchronous better-sqlite3 in the main process; indexes on every filter; React Query caches screens and refetches on `ev:data-changed` only |
| NFR-02 offline | No server; bundled fonts and photos; CSP `connect-src 'self'`; network only in updater, support sync and `shell.openExternal` |
| NFR-03 integrity | One `db.transaction` per action; `moveStock` only; CHECK constraints; WAL + `synchronous=NORMAL`; integrity check at start |
| NFR-04 backup | `db.backup()` online API; schedule (start, 3 h, close); second folder; `before_update` and `before_restore` |
| NFR-05 security | Electron checklist, page-bound IPC, Zod everywhere — see [03e](03e-security.md) |
| NFR-06 audit | `audit()` called inside the same transaction as the change |
| NFR-08 one copy | `app.requestSingleInstanceLock()` |

## 7. Deployment view

| Item | Where |
|---|---|
| App files | Under `%LOCALAPPDATA%\Programs` (per-user NSIS install; the folder can be changed in the installer) |
| Data | `%APPDATA%\SURGICOZ\surgicoz.db`, `appearance.json`, logs |
| Bundled resources | `resources\drizzle` (migrations), `resources\docs\seed-data.json`, `resources\assets\catalog` |
| Backups | `Documents\SURGICOZ Backups` and the chosen second folder |
| Updates | GitHub Releases of `talhaisrarkhan/SURGICOSE-DESKTOP` |
| Support service | `https://surgicoz.vercel.app/api/desktop/support/sync` |

Uninstalling never deletes the data folder (`deleteAppDataOnUninstall: false`).

## 8. Architecture decision records

### ADR-001: Offline desktop app on Electron, not a web app
Date: 8 Dec 2026 · Status: Accepted
Context: frequent power and internet cuts; client wants no monthly server cost; a web version already exists.
Decision: Electron desktop app; all logic local.
Alternatives: the existing web app (needs internet); Tauri (smaller, but Rust and less mature printing).
Consequences: works offline; one PC only; updates via GitHub; no remote access to data.

### ADR-002: SQLite with better-sqlite3, synchronous transactions
Date: 8 Dec 2026 · Status: Accepted
Context: money and stock need strict transactions; one user.
Decision: one SQLite file, WAL, foreign keys, CHECK constraints; services take a transaction and are synchronous.
Alternatives: PostgreSQL (needs a server); IndexedDB (no SQL, weak transactions).
Consequences: no concurrency problems; backups are a single file; native module must match Electron.

### ADR-003: All logic in the main process behind a typed, validated IPC API
Date: 8 Dec 2026 · Status: Accepted
Decision: screens never touch the database; `src/shared/api.ts` is the contract; Zod parses every call.
Consequences: a future sync layer can wrap the services; the renderer can run sandboxed.

### ADR-004: Money in integer paisa; dates as Karachi day strings
Decision: integers for money, `YYYY-MM-DD` text for business dates, ISO UTC for instants.
Consequences: no float errors; "today" is always Karachi's today.

### ADR-005: Stock is the sum of moves, through one function
Decision: `stock_moves` is the ledger; `batches.qty_on_hand` is a cache updated only by `moveStock` in the same transaction.
Consequences: a full ledger and trace for every unit; impossible to change stock silently.

### ADR-006: Licence by Ed25519 signature; read-only without it
Decision: key = signature of machine ID + business name; public key in the app; private key never in the repo; no lock-out from data.
Consequences: offline licensing; one key per PC; lost private key means new pair and new keys.

### ADR-007: Customer screen as a second window with its own preload
Date: 14 Dec 2026 · Status: Accepted
Decision: separate page and preload (`window.kiosk`); each IPC call bound to one page; orders priced in main.
Alternatives: a local web server for phones (rejected: brief forbids local servers; security).
Consequences: customers can't reach any other call or see costs.

### ADR-008: Warranty signatory details in the database, not in code
Date: 15 Dec 2026 · Status: Accepted
Decision: Settings → Warranty on bills stores name, father's name, CNIC and notes; the code only has the template.
Consequences: no personal ID data in the Git history; each shop sets its own signatory.

### ADR-009: Edits, deleted items and undo
Date: 23 Dec 2026 · Status: Accepted
Context: the approved prototype lets the owner edit and delete everything; BR-12 forbids losing money records.
Decision: deleting sets `deleted_at` and reverses the stock; every total ignores deleted rows; "Delete for good" only hides the item from the list (`bin_hidden`). An edit writes stock moves for the difference only (`services/doc-stock.ts`). Undo records the reverse of the last change with temporary SQLite triggers (`services/undo.ts`) and replays it in one transaction; only the newest change can be undone, within 60 seconds. A person buying on credit is a customer with `is_person`.
Alternatives: keep returns as the only correction (rejected: not the prototype); an undo routine per feature (rejected: easy to miss a table).
Consequences: nothing is ever lost and the database file keeps every record; every new query over money must skip `deleted_at`; migration 0004 only adds columns.

---
Change log: 1.1 (23 Dec 2026) ADR-009. 1.0 (15 Dec 2026) first version.
