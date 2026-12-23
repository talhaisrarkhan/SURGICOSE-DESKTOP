# 05 · Test strategy, test cases and UAT

Version 1.1 · 23 Dec 2026 · Phase 5 (Testing) · Results at v0.4.0: **210 unit/service tests and 25 end-to-end tests, all passing**

## 1. Test strategy

| Level | What it checks | Tools | Where | Who / when |
|---|---|---|---|---|
| Unit | Pure rules: money, dates, FEFO, report maths, Code 128, WhatsApp text | Vitest (in Electron's Node) | `tests/unit` | Developer; every push (CI) |
| Service / integration | Every service against a real seeded SQLite in memory, through the same transactions as the app | Vitest | `tests/main` | Developer; every push |
| End-to-end | Main flows in the built Electron app on a copy of the demo database | Playwright `_electron` | `tests/e2e` | Developer; every push and every release |
| Safety | Interrupted transactions, CHECK constraints, pragmas, restore | Vitest | `tests/main/safety.test.ts`, `backup.test.ts` | Every push |
| Performance | Bill save < 300 ms, start < 3 s | Manual timing on a 4 GB PC | — | Before go-live |
| Security | Electron checklist, `pnpm audit` | Review ([03e](03e-security.md)) | — | Before each release |
| UAT | The owner accepts the software | Owner on the shop PC | §6 below | At installation |

Not used (and why): load testing (one user), OWASP ZAP (no web server), mobile device matrix (desktop only).

## 2. Test plan
- **Environments:** developer PC (Linux) with `pnpm test` / `test:e2e`; CI on `windows-latest` (GitHub Actions) on every push and tag; the shop PC for UAT.
- **Data:** unit/service tests use the real seed (106 products, 4 wholesalers) in memory; e2e uses `pnpm seed:demo` (7 customers, 243 bills over 60 days, returns, payments). Never the real data file.
- **Entry criteria for a release:** CI green on Windows; no open critical or high bug.
- **Exit criteria for UAT:** every UAT step passes, or failures are accepted in writing.
- **Platforms:** Windows 10 and 11 x64 (CI on Windows Server; shop PC Windows 11).
- **Coverage goal:** every money and stock rule has a service test (about 70%+ of business logic); every main flow has an e2e test.

## 3. Running the tests
```bash
pnpm test        # unit + service (Vitest under Electron)
pnpm test:e2e    # builds, makes the demo database, runs Playwright against Electron
pnpm typecheck && pnpm lint
```
CI uploads the Playwright report when e2e fails. Known local quirk: on some Linux desktops the e2e window gets an outside close request; CI on Windows is the reference.

## 4. Test cases and traceability

Status is the result at v0.4.0. Some test names changed with the new screens; the files are the reference. File: `u/` = tests/unit, `m/` = tests/main, `e/` = tests/e2e.

| ID | Requirement | Steps (summary) | Expected result | Automated in | Status |
|---|---|---|---|---|---|
| TC-POS-001 | POS-001 | Scan `SKU/BATCH` on New sale, save cash bill | Line pinned to that batch; bill prints | e/sales.spec "a cash sale by scanning SKU/BATCH" ; u/sale "parses SKU/BATCHNO labels" | Pass |
| TC-POS-002 | POS-002, BR-01 | Credit sale to a hospital | Hospital price used | e/sales.spec "credit sale to a hospital"; u/sale "hospital price for hospitals…" | Pass |
| TC-POS-003 | POS-003, BR-04 | Sell more than the first batch holds | Earliest expiry first, expired/stopped skipped, split lines, no-expiry last | m/sales "takes the batch that expires first…"; u/sale, u/stock | Pass |
| TC-POS-004 | POS-003 | Pin a line to a batch | Only that batch used, claimed before FEFO lines | m/sales "a pinned line uses only its batch…" | Pass |
| TC-POS-005 | POS-005, NFR-03 | Bill with one line short of stock | Nothing saved; invoice number not used | m/sales "never lets stock go negative…"; m/safety | Pass |
| TC-POS-006 | POS-004, BR-05 | Walk-in on credit | Refused | m/sales "the walk-in customer can't buy on credit" | Pass |
| TC-POS-007 | BR-11 | Several bills, one failing | Invoice numbers sequential, no gaps | m/sales "invoice numbers are sequential…" | Pass |
| TC-POS-008 | POS-005 | Discount and tax on a bill | Shares per line add up exactly; cost copied | m/sales "copies the batch cost; splits…"; u/money | Pass |
| TC-BILL-001 | BILL-003, BR-16 | Set warranty in Settings, open a bill | Statement with name, S/O, CNIC, shop; notes; signature line | e/customers-shop "warranty…"; m/warranty (3 tests) | Pass |
| TC-RET-001 | RET-001 | Return more than sold − returned | Refused; full return refunds exactly | m/sales "can't return more…"; u/sale | Pass |
| TC-RET-002 | RET-002, BR-13 | Return 1 damaged, 1 good | Damaged written off, loss in profit; good back on shelf | e/customers-shop "Returns page…"; m/orders (3 tests) | Pass |
| TC-RET-003 | RET-003, BR-14 | Return on credit vs walk-in | Balance lowered vs cash refund | m/sales (2 tests); e/sales "customer return…" | Pass |
| TC-RET-004 | RET-004 | Search returns page | Finds by number, customer, item | m/orders "the Returns page finds bills…" | Pass |
| TC-INV-001 | INV-001 | Add product with stock | One opening batch; prices default cost + 15% | m/inventory (7 tests) | Pass |
| TC-INV-002 | INV-002 | Inventory summary | Low, expiring 90 d, expired, stock value at cost | m/inventory "summarises stock…"; u/stock | Pass |
| TC-INV-003 | INV-003 | Stop sale, try to sell, release | Blocked, then sellable | e/stock "stop sale of a batch…"; m/inventory, m/trace | Pass |
| TC-INV-004 | INV-004 | Open stock ledger | Every move with source and running balance | m/inventory "shows every move…" | Pass |
| TC-INV-005 | INV-005 | Upload, replace, remove photo; upload non-photo | Works; non-photo refused | m/inventory (2 tests) | Pass |
| TC-INV-006 | INV-006 | Add, rename, delete category | Products moved; last can't be deleted | e/stock "add, rename and delete a category…"; m/inventory | Pass |
| TC-PUR-001 | PUR-001, BR-09 | Balances, refunds, advances, ageing, soft delete | Formula; refund capped; advance used; oldest first | m/purchases (8 tests) | Pass |
| TC-PUR-002 | PUR-002 | New PO suggestions | Twice the minimum | m/purchases "low-stock suggestions…" | Pass |
| TC-PUR-003 | PUR-003, BR-03 | Receive with batch and expiry | Batches + moves; cost = latest rate; estimates recalculated; flagged if above sale price | e/stock "receive a purchase order…"; m/purchases (5 tests) | Pass |
| TC-PUR-004 | PUR-004 | Overpay, refund | "They owe you", refund → Rs 0 | e/stock "overpay a wholesaler…" | Pass |
| TC-PUR-005 | PUR-005, BR-10 | Return stock to wholesaler | Stock down, owed down by qty × cost; ledger shows it; refusals | e/stock "return stock to a wholesaler…"; m/purchases (4 tests) | Pass |
| TC-CUS-001 | CUS-002, BR-06, BR-07 | Balance, past due, ageing | Formula; oldest first; opening balance oldest | m/customers (3 tests) | Pass |
| TC-CUS-002 | CUS-003, BR-08 | Payment over balance / tax for pharmacy | Refused | m/customers "can't exceed the balance…" | Pass |
| TC-CUS-003 | CUS-001 | Duplicate name, walk-in edit, delete with balance, bad email | Refused | m/customers (4 tests) | Pass |
| TC-CUS-004 | CUS-004 | Reminder text, WhatsApp number | Past due mentioned only when some; 0 → 92 | u/whatsapp (5 tests) | Pass |
| TC-TRC-001 | TRC-001 | Trace a batch | Source, stock, customers net of returns, recall list | m/trace (6 tests) | Pass |
| TC-TRC-002 | TRC-002 | Labels | One per sellable batch, SKU/BATCHNO, Code 128 valid | m/trace "one label…"; u/code128 (4 tests) | Pass |
| TC-RPT-001 | RPT-002, A5 | Period report | Sold − Bought − Expenses = Profit; returns on their own day | m/reports, u/report | Pass |
| TC-RPT-002 | RPT-002 | Money figures | Received, credit and cash position agree | m/reports "money received…" | Pass |
| TC-RPT-003 | RPT-003 | Export 30-day Excel | 7 sheets, frozen headers, filters, SUM totals match | e/app "export the 30-day Excel file…"; m/reports | Pass |
| TC-RPT-004 | RPT-001 | Dashboard | Tiles, 30 bars, Today's work order | m/reports "tiles, 30 bars…" | Pass |
| TC-RPT-005 | RPT-004 | Future-dated expense | Refused; audit row | m/reports "refuses a future date…" | Pass |
| TC-CAT-001 | CAT-001, BR-15 | Price list for a hospital | Hospital price only; no cost in data; Excel one price column; WhatsApp text | e/customers-shop "price list…"; m/orders (2 tests) | Pass |
| TC-CAT-002 | CAT-002, CAT-003 | Customer orders on screen, staff bills it | Priced in main, no stock moved; billed once; walk-in needs name; cancel kept | e/customers-shop "customer screen…"; m/orders (4 tests) | Pass |
| TC-SET-001 | SET-001, NFR-06 | Save settings twice | Audit row once; bad input refused | m/safety (2 tests) | Pass |
| TC-SET-002 | SET-002 | Automatic backups | Valid file; second folder; keep 30; manual never pruned | m/backup (3 tests) | Pass |
| TC-SET-003 | SET-003, NFR-04 | Back up, change, restore | Data matches the backup; foreign files and newer versions refused; export zip | e/app "back up now…"; m/backup (4 tests) | Pass |
| TC-SET-004 | SET-004 | No licence, then key | Read-only; backups work; key unlocks | e/app "everything opens read-only…"; m/licence (2 tests) | Pass |
| TC-SET-006 | SET-006 | Support offline then online | Pending, sent, reply unread; caps; silent offline | m/support (6 tests) | Pass |
| TC-SET-007 | SET-007 | Support export | Zip with newest backup, logs, note | m/licence "zips the newest backup…" | Pass |
| TC-SET-009 | SET-009 | Dark + Ocean, restart | Kept | e/app "dark mode and the Ocean accent…" | Pass |
| TC-SEED-001 | Brief §7 | First run | 106 products, estimates, photos, expected wholesaler balances; can't seed twice | m/seed (5 tests) | Pass |
| TC-EDT-001 | EDT-001, BR-19 | Edit, delete and put back a bill | Same number; only the difference moves in stock; balance follows; refused when stock is short or a return exists | m/edits (4 tests); e/edits "edit a saved bill…" | Pass |
| TC-EDT-002 | EDT-001, BR-18 | Receive a purchase, then correct it | Stock, what is owed and cost follow; selling prices don't | m/edits; e/edits "a new purchase with a new product…" | Pass |
| TC-EDT-003 | EDT-002 | Undo each kind of change | Every table exactly as before | m/edits "puts every table back…" | Pass |
| TC-EDT-004 | EDT-003 | Delete for good | No longer listed; the record stays | m/edits | Pass |
| TC-EDT-005 | EDT-004 | Hold a bill, bring it back | As it was | m/edits; e/edits "hold a bill…" | Pass |
| TC-EDT-006 | EDT-005 | Edit prices, type one | Only that one changes | e/edits "change many prices…" | Pass |
| TC-EDT-007 | BR-18 | Update an existing database to 0004 | No value the owner entered changes | m/edits "migration 0004…" | Pass |
| TC-UI-001 | NFR-07 | Open all 33 screens, normal and at 1000 px wide in dark mode | Right heading, no error logged, nothing wider than the window | e/screens (2 tests) | Pass |
| TC-NFR-01 | NFR-01 | Time a 5-line bill save and app start on the shop PC | < 300 ms; < 3 s | Manual | Not run yet |
| TC-NFR-02 | NFR-02 | Unplug network; bill, receive, report, backup | All work; support shows "will send" | Manual (UAT step 10) | Not run yet |
| TC-SET-008 | SET-008 | PIN lock | — | — | Not built |

## 5. Bug report format
Use the GitHub issue template ([bug_report.md](../../.github/ISSUE_TEMPLATE/bug_report.md)): title, version and PC, steps, expected vs actual, severity (critical / high / medium / low), screenshot, linked test case. A support export can be attached privately. Every fixed bug gets a regression test.

**Bug log:** GitHub Issues on the repository. Notable fixed defects so far:
| # | Found | Defect | Fix |
|---|---|---|---|
| 1 | 14 Dec 2026 | Release workflow uploaded files in parallel and created duplicate v0.1.0 releases | Build with `--publish never`, then one `gh release create` (a2b4014) |
| 2 | 14 Dec 2026 | Temp folders left after Electron tests; Windows couldn't delete open DB files | Close databases first, remove folders after each test (50f2893, bc6b250) |
| 3 | 14 Dec 2026 | Tests contacted the real support server | `SURGICOZ_OFFLINE` flag in tests and demo |

## 6. UAT checklist and sign-off (on the shop PC)

Follows [INSTALL.md](../INSTALL.md). Tick each step; write any problem in the notes.

| # | Step | Pass? | Notes |
|---|---|---|---|
| 1 | Installer runs; SURGICOZ opens maximised | | |
| 2 | Licence key accepted; read-only bar gone | | |
| 3 | Business card, Warranty on bills, printer set in Settings | | |
| 4 | Second backup folder chosen; Back up now writes to both | | |
| 5 | 106 products listed with no stock; stock in hand entered for the shelf (Inventory → Add stock) | | |
| 6 | Scanner adds an item on New sale (test in Notepad first) | | |
| 7 | Cash bill saved and printed with the warranty; PDF saved | | |
| 8 | Credit bill to a hospital at the hospital price; balance shows on Customers | | |
| 9 | Return one item as damaged, one back on shelf | | |
| 10 | With the network cable unplugged: bill, receive stock, report | | |
| 11 | Receive a purchase order with batch and expiry | | |
| 12 | 30-day report exported to Excel and opened | | |
| 13 | Price list printed for a pharmacy; no cost shown | | |
| 14 | Customer screen on the second display: order placed and billed | | |
| 15 | Test restore from the second folder; data correct | | |
| 16 | Support question sent; reply received | | |

Open issues accepted by the client: ______________________

| Client (owner) | Signature | Date |
|---|---|---|
| | | |

UAT sign-off triggers the UAT payment milestone ([02](02-plan.md) §1).

---
Change log: 1.1 (23 Dec 2026) edits, undo and screen tests; results at v0.4.0. 1.0 (15 Dec 2026) first version; results at v0.2.1.
