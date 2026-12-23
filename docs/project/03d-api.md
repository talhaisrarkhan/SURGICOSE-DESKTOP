# 03d · API contract (IPC) and external HTTPS calls

Version 1.1 · 23 Dec 2026 · Phase 3d (Design) · Status: built

SURGICOZ Desktop has **no REST API and no local server** (Brief §2). Its "API" is the typed IPC bridge between the screens and the main process. The contract is code: `src/shared/api.ts` (types, `CH` channel names), `src/shared/schemas.ts` (Zod inputs), `src/preload/index.ts` and `src/preload/customer.ts` (bridges), `src/main/ipc.ts` (handlers). This document explains the rules and lists every call.

## 1. Conventions

- **Transport:** `ipcRenderer.invoke(channel, input)` ↔ `ipcMain.handle(channel)`. One input argument (or none).
- **Channel names:** `group:action` in kebab case, for example `sales:create`, `inventory:stop-sale`. Events pushed to the screens start with `ev:`.
- **Screen API:** `window.api.<group>.<method>(input)` returns a Promise of the data, or throws `ApiError` with the message and field.
- **Money:** inputs typed by people are strings in rupees (`"1250.50"`), parsed by Zod into integer paisa; outputs are integer paisa.
- **Dates:** business dates `YYYY-MM-DD` (Karachi); instants ISO UTC.
- **Ids:** text UUIDs.

## 2. Every call goes through `handle()`
1. **Sender check:** the call must come from the page it belongs to. App calls only answer `index.html` (`isTrustedUrl`); customer-screen calls (`customerScreen: true`) only answer `customer.html` (`isCustomerUrl`). Anything else gets `Blocked.`
2. **Validation:** the input is parsed with its Zod schema (rule 7), even if the screen already checked.
3. **Licence:** calls marked `writes` are refused in read-only mode, unless also marked `free`.
4. **Work:** the service runs, writes in one `db.transaction`, and writes audit rows inside it.
5. **Refresh:** after a write, `ev:data-changed` is broadcast so every window refetches (rule 6).

### Standard result format
```ts
type Result<T> = { ok: true; data: T } | { ok: false; error: string; field?: string };
```
```json
{ "ok": true, "data": { "id": "6f1c…", "message": "Bill SSS-1244 saved", "invoiceNo": "SSS-1244" } }
{ "ok": false, "error": "CNIC: enter it like 12345-1234567-1", "field": "warrantyCnic" }
```

### Error types (the guide's status codes, mapped)
| Situation | Result | Guide equivalent |
|---|---|---|
| Input fails Zod | `ok:false`, first issue's message, `field` = its path | 400 |
| Wrong page called it | `ok:false`, `Blocked.` | 403 |
| No valid licence, write call | `ok:false`, read-only message | 401/403 |
| Business rule (`UserError`): short stock, over balance, duplicate code… | `ok:false`, owner-readable message, optional `field` | 409/422 |
| Unexpected error | `ok:false`, "Something went wrong and nothing was saved…"; full error in the log | 500 |

## 3. Calls

Legend: **W** = writes (refused in read-only), **F** = allowed in read-only, **K** = customer screen only. Everything else is a read.

| Group | Method → channel | Input | Output | Flags |
|---|---|---|---|---|
| app | info → `app:info` | — | version, data file, integrity | |
| | openExternal → `app:open-external` | https URL | — | |
| | copy → `app:copy` | text | — | |
| | showDataFile, showExport | —, path | — | |
| | supportExport → `app:support-export` | — | zip path on Desktop | |
| licence | status / save → `licence:status`, `licence:save` | LicenceInput | LicenceStatus | save: W F |
| update | state / check / install → `update:*` | — | UpdateState | |
| settings | get → `settings:get` | — | SettingsView | |
| | saveBusiness / saveTax / saveWarranty → `settings:business`, `:tax`, `:warranty` | BusinessInput / TaxInput / WarrantyInput | changed | W |
| | changes | — | recent changes from the audit log | |
| appearance | get / set → `appearance:get`, `:set` | Appearance | AppearanceState | (file, not the database) |
| inventory | list, highDemand, detail, categories, units, ledger | —, id | views | |
| | create, update, remove, saveCategories, deleteCategory, stopSale, releaseSale, writeOff, uploadPhoto, removePhoto, savePrices, addStock, editBatch, editStockChange, deleteStockChange | product / category / batch / stock inputs | Saved / message | W |
| purchases | view, order, returnable, suggestions, products, statement | —, id | views | |
| | addSupplier, editSupplier, deleteSupplier, pay, refund, save, remove, returnStock, editReturn, deleteReturn | supplier / money / purchase / return inputs | Saved (save adds `warn`) | W |
| customers | options, list, statement, statementExcel | —, id | views | |
| | add, edit, remove, pay | CustomerInput… / CustomerPaymentInput | Saved | W |
| sales | pos, bill, list, forEdit, returns(query) | —, id, BillsQuery, text | views | |
| | create → `sales:create` | SaleInput (with optional `orderId`) | Saved + invoiceNo | W |
| | returnItems → `sales:return` | ReturnInput (lines with `damaged`) | Saved | W |
| | update, remove, editReturn, deleteReturn | EditSaleInput / id / EditReturnInput | Saved | W |
| money | payments; edit, remove | EditMoneyInput / id | MoneyEntry[]; Saved | edit, remove: W |
| bin | list; restore, hide, empty | BinInput | BinItem[]; message | all but list: W |
| undo | run | the change's token | message | W |
| catalog | priceList → `catalog:price-list` | `{type}` | PriceListView (no cost, one price) | |
| | priceListExcel | type, category, in stock, for name | saved path | |
| orders | waiting → `orders:waiting` | — | OrderView[] | |
| | cancel → `orders:cancel` | id | message | W |
| | hold | HoldInput | Saved | W |
| customerScreen | state, open, close → `customer-screen:*` | `{customerId}` | CustomerScreenState | |
| kiosk (`window.kiosk`) | data → `kiosk:data` | — | KioskData (items at the customer's price, max qty, no stock count) | K |
| | order → `kiosk:order` | KioskOrderInput | order number | W K (notifies staff) |
| trace | home, search, batch, labels | —, text, id, LabelsInput | views | |
| print | printers / page / pdf | —, `{silent}`, name | info / message / path | |
| | savePrinter → `print:save` | PrinterInput | message | W F |
| dashboard | view | — | views | |
| reports | get, excel → `reports:get`, `:excel` | ReportQuery | Report / path | |
| expenses | list; add, edit, remove | expense inputs / id | ExpenseRow[]; Saved | add, edit, remove: W |
| support | state, unread, ticket, seen, sync | —, id | views / outcome | |
| | open, reply, close | SupportOpenInput / SupportReplyInput / id | Saved | W F |
| backup | status, openFolder, pickRestore | — | status / RestoreInfo | |
| | now, chooseSecondFolder, clearSecondFolder | — | path / status | W F |
| | restore, exportAll | — | restarts / zip path | (always allowed: never lock the owner out) |

### Events (main → screens)
| Channel | Payload | Sent when |
|---|---|---|
| `ev:data-changed` | — | After any write |
| `ev:appearance` | AppearanceState | Mode or accent changed, or Windows theme changed |
| `ev:update` | UpdateState | Update check or download progress |
| `ev:licence` | LicenceStatus | Licence saved |
| `ev:kiosk` | — | Customer screen opened/closed or an order arrived |

## 4. External HTTPS calls (the only network use)

### 4.1 Support sync — `POST {SURGICOZ_SUPPORT_URL}/api/desktop/support/sync`
- Default base URL `https://surgicoz.vercel.app`. Runs on start, every 10 minutes and right after sending; 20 s timeout; silent on failure; skipped with no licence or when `SURGICOZ_OFFLINE` is set.
- **Auth:** the body carries the licence (machine ID, business, key). The web app verifies the Ed25519 signature with `DESKTOP_LICENCE_PUBLIC_KEY`.
- **Request** (`SyncRequest`, `src/shared/support.ts`):
```json
{
  "v": 1,
  "licence": { "machineId": "79D1-…", "business": "Sajjad Surgical Supply", "key": "…" },
  "push": { "tickets": [ { "ref": "local-id", "remoteId": null, "subject": "Printer", "topic": "problem",
    "status": "open", "messages": [ { "ref": "msg-id", "body": "…", "createdAt": "2026-12-15T07:00:00Z" } ] } ] },
  "since": "2026-12-15T06:50:00Z"
}
```
  Limits: 30 tickets and 50 messages per ticket per call; subject 1–120, body 1–4000 chars.
- **Response** (`SyncResponse`): `pushed` (remote ids and numbers), `rejected` (ref + reason, e.g. spam caps: 15 unresolved, 20 new a day), `pull.tickets` (status changes), `pull.replies`, and the new `cursor`.

### 4.2 Updates — GitHub Releases
electron-updater reads `latest.yml` from the latest release of `talhaisrarkhan/SURGICOSE-DESKTOP` once a day (first check shortly after start) and downloads `SURGICOZ-Setup-<v>.exe` with its blockmap. No credentials.

### 4.3 WhatsApp
`https://wa.me/92…` links open in the default browser through `shell.openExternal` (https only). No API calls.

## 5. Versioning and changes
- The IPC contract ships inside one app build, so screens and main always match; no versioning is needed inside the app.
- `SyncRequest.v` versions the web endpoint. A breaking change means `v: 2`, with the web app accepting both until every shop has updated.
- Adding a call: add the channel to `CH`, the method to `Api`, the Zod schema, the preload line, the handler with the right flags, and a test.

---
Change log: 1.1 (23 Dec 2026) edits, money, bin and undo. 1.0 (15 Dec 2026) first version.
