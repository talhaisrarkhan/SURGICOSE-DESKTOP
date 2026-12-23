# 01 · Requirements: BRD and SRS

Version 1.0 · 15 Dec 2026 · Phase 1 (Requirements) · Status: built against, draft for signature

For a small client project the BRD is merged into the SRS. The detailed rules live in [DESKTOP_BRIEF.md](../DESKTOP_BRIEF.md), cited as *Brief §n*; this document gives every requirement an ID so it can be traced to tests ([05 Testing](05-testing.md)) and changes.

## Part A · Business requirements (BRD)

### A1. Background and objectives
See [00 Charter](00-charter.md) §1–3.

### A2. Current process ("as-is")
1. Wholesalers deliver goods with a paper bill. The owner files it; batch numbers and expiry dates are rarely written down.
2. Sales are written on a paper bill book, or not at all for walk-ins. Credit sales are noted in a register.
3. Payments from hospitals (often with income tax deducted) are noted by hand against the register.
4. Profit, stock value and slow payers are estimated, not measured.
5. When a manufacturer recalls a batch, there is no way to know who bought it.

### A3. Future process ("to-be")
1. **Receive:** a purchase order is received line by line with batch number, made-on and expiry dates. Stock, the wholesaler's balance and the product cost update at once.
2. **Sell:** the owner scans or searches items. The app picks the batch that expires first, uses the right price for the customer type, and saves the bill in one step. The bill prints with the drug warranty.
3. **Credit:** credit bills add to the customer's balance; payments and returns clear the oldest bills first; past-due and ageing are automatic.
4. **Control:** expiring, expired, stopped and low-stock items show on the dashboard and in Inventory. A batch can be stopped, traced and recalled in minutes.
5. **Report:** profit, money received, credit and item performance for any day or period, on screen, in Excel or as WhatsApp text.
6. **Protect:** backups happen on their own, to two places.

### A4. Business rules (summary; full text in Brief §5)
| ID | Rule |
|---|---|
| BR-01 | Hospitals pay the hospital price; pharmacies and walk-ins pay the pharmacy price. No retail price. |
| BR-02 | A bill price can be edited; below cost shows a red warning but is allowed. |
| BR-03 | Receiving sets product cost to the latest rate (not an average). Sale prices stay (from 0.4.2, estimates too). |
| BR-04 | Stock is sold earliest-expiry first (FEFO); no-expiry batches last. Expired (expiry today or earlier), stopped and written-off batches are never sold. |
| BR-05 | Walk-in customers can't buy on credit. No credit limit for others. |
| BR-06 | Customer balance = opening + Σ(sale total − paid at sale) − Σ(payments + tax deducted) − Σ(return total − cash refund). |
| BR-07 | Past due = unpaid bill amounts older than 30 days; payments clear oldest first. Ageing 0–30, 31–60, over 60. |
| BR-08 | Tax deducted on a payment is allowed for hospitals only. From 0.4.0 a payment above the balance is kept as the customer's advance. |
| BR-09 | Paying a wholesaler more than owed is allowed (advance). A wholesaler refund is capped at what they owe you and counts as money received. |
| BR-10 | Returning stock to a wholesaler lowers what you owe by qty × batch cost; it changes neither profit nor cash. |
| BR-11 | Invoice (`SSS-1001`…) and PO (`PO-1`…) numbers are sequential with no gaps. |
| BR-12 | Money is never hard-deleted: sales, payments, purchases, returns and stock moves are kept; corrections are returns, or edits and deletes that keep the record (`deleted_at`) and move only the difference (from 0.4.0). |
| BR-13 | Customer return condition: **Back on shelf** (stock back to the same batch, cost comes off "Bought for") or **Damaged** (credited, then written off; the whole refund comes off profit). |
| BR-14 | Credit customers' refunds come off their balance; walk-ins get cash back. |
| BR-15 | Price lists and the customer screen show only the price that customer type pays: never cost, the other price, or stock counts. |
| BR-16 | Every bill carries the Drugs Act 1976 s.23 warranty once a signatory is set in Settings. |
| BR-18 | A selling price changes only when the owner types a new one, even if it is still marked as an estimate (from 0.4.2). An empty price in Edit product keeps the old one. Editing a purchase corrects that batch's cost and the cost on lines sold from it, never a product's prices. |
| BR-19 | A bill with returns can't be edited or deleted until its returns are deleted. An edit that would take stock below zero is refused whole. |
| BR-17 | Sales tax is off by default; when on, it is split across lines and the bill shows the FBR placeholder. |

### A5. Reports the business needs
Daily, 7, 30 and 90-day reports: Sold for − Bought for − Expenses = Profit; money received; new credit; credit to collect; items; customers with four breakdowns; bills; money in and out with cash position; "What to do" hints. Excel workbook with 7 sheets. See Brief §6.10.

### A6. Out of scope
See [00 Charter](00-charter.md) §4.

## Part B · Software requirements (SRS)

### B1. Introduction
- **Purpose:** define what SURGICOZ Desktop must do, precisely enough to build and test.
- **Scope:** the Windows desktop app, its installer and updater, and the one HTTPS endpoint it calls on the SURGICOZ web app for support questions.
- **References:** Brief (DESKTOP_BRIEF.md), prototype (prototype-SURGICOZ.html), seed data (seed-data.json).

### B2. Overall description
- **User classes:** one **Owner** (all features). Optional **counter staff** using the same login-free app. **Customers** use only the customer screen (second window) to place orders.
- **Operating environment:** Windows 10/11 x64, 4 GB RAM, screen 1280×720 or larger; optional second display; USB barcode scanner (keyboard mode); any Windows printer (A4 or label printer).
- **Constraints:** offline first; English only; one PC; SQLite file in the user's AppData.

### B3. Functional requirements

Priority uses MoSCoW: **M** must, **S** should, **C** could. "Status" is the state in v0.2.1.

#### POS · New sale (Brief §6.2)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| POS-001 | The system shall let the owner add items by search or barcode scan, matching `SKU/BATCHNO`, then batch no, then SKU, then a single name match. | M | Done |
| POS-002 | The system shall price each line for the selected customer's type (BR-01) and allow price edits with a below-cost warning. | M | Done |
| POS-003 | The system shall pick batches FEFO, allow pinning a line to one batch, and split a line across batches when needed. | M | Done |
| POS-004 | The system shall take payment by cash, JazzCash, bank, or credit with an optional advance (not for walk-ins). | M | Done |
| POS-005 | The system shall save the whole bill in one transaction and refuse it, saving nothing, if any stock is short. | M | Done |
| POS-006 | The system shall support F2 (search), Enter (add), Ctrl+S (save), and print on save when set. | S | Done |
| POS-007 | The system shall let the owner add a new customer from the sale screen. | S | Done |

#### BILL · Bill view (Brief §6.3)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| BILL-001 | The system shall show an A4 bill with business details, invoice number, customer, lines (item, batch, expiry, qty, rate, amount) and totals. | M | Done |
| BILL-002 | The system shall print the bill, save it as PDF, and copy it as WhatsApp text. | M | Done |
| BILL-003 | The system shall print the drug warranty (name, father's name, CNIC, shop name and address, notes, signature line) set in Settings. | M | Done |
| BILL-004 | When sales tax is on, the bill shall read "Sales tax invoice" and show the FBR placeholder. | S | Done |

#### RET · Customer returns (Brief §6.4)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| RET-001 | The system shall let the owner return up to sold minus already returned, per line. | M | Done |
| RET-002 | Each returned line shall be marked Back on shelf or Damaged (BR-13). | M | Done |
| RET-003 | A credit customer's return shall lower the balance; a walk-in gets a cash refund (BR-14). | M | Done |
| RET-004 | A Returns page shall find bills by number, customer or item and list the latest returns. | S | Done |

#### INV · Inventory (Brief §6.5)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| INV-001 | The system shall let the owner add, edit and soft-delete products with code, category, unit, cost, hospital and pharmacy prices, minimum stock, batch and expiry. | M | Done |
| INV-002 | The system shall list products with tabs All, Low, Expiring (90 days), Expired, High demand. | M | Done |
| INV-003 | The system shall let the owner stop sale, release and write off batches, with audit rows. | M | Done |
| INV-004 | The system shall keep a stock ledger per product with a running balance and links to sources. | M | Done |
| INV-005 | The system shall let the owner upload, replace and remove a product photo (WebP, large and thumbnail). | S | Done |
| INV-006 | The system shall manage categories: rename, add, delete with move of products; the last can't be deleted. | S | Done |

#### PUR · Wholesalers and purchases (Brief §6.6)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| PUR-001 | The system shall manage wholesalers (add, edit, soft delete, restore) with balances and ageing. | M | Done |
| PUR-002 | The system shall create purchase orders, pre-filled with low-stock items at twice the minimum. | M | Done |
| PUR-003 | The system shall receive orders by line with batch, made-on and expiry dates, creating batches and stock moves and updating cost (BR-03). | M | Done |
| PUR-004 | The system shall record payments (advances allowed) and refunds (BR-09). | M | Done |
| PUR-005 | The system shall return stock to a wholesaler from their batches only (BR-10). | M | Done |

#### CUS · Customers (Brief §6.7)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| CUS-001 | The system shall manage customers (name, hospital/pharmacy, location, phone, WhatsApp, email). | M | Done |
| CUS-002 | The system shall show each customer's balance, past due, oldest unpaid bill and statement. | M | Done |
| CUS-003 | The system shall record payments with tax deducted for hospitals (BR-08). | M | Done |
| CUS-004 | The system shall copy a WhatsApp payment reminder and open the customer's WhatsApp chat. | S | Done |

#### TRC · Batch trace and labels (Brief §6.8–6.9)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| TRC-001 | The system shall trace a batch: source, stock, who received it (net of returns), with a recall list. | M | Done |
| TRC-002 | The system shall print Code 128 labels (`SKU/BATCHNO`) on A4 3×7 sheets or a label printer. | S | Done |

#### RPT · Dashboard and reports (Brief §6.1, §6.10)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| RPT-001 | The dashboard shall show sales, profit, stock value and credit tiles, a 30-day stacked chart, Today's work, low stock and latest bills. | M | Done |
| RPT-002 | Reports shall cover daily, 7, 30 and 90 days with Summary, Items, Customers, Bills and Money. | M | Done |
| RPT-003 | Reports shall export a 7-sheet Excel file, print, and copy as WhatsApp text. | M | Done |
| RPT-004 | The owner shall be able to record expenses. | M | Done |

#### CAT · Price list and customer screen (Brief §6.16–6.17)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| CAT-001 | The system shall produce a price list for hospitals, pharmacies or one customer, showing only their price (BR-15), as print, PDF, Excel and WhatsApp text. | S | Done |
| CAT-002 | The system shall open a customer screen (second display when present) where a customer builds an order at their price. | S | Done |
| CAT-003 | Staff shall see waiting orders, put one on a bill, and the order is marked billed in the same transaction. | S | Done |

#### SET · Settings, backup, licence, support, updates (Brief §6.11–6.15, §10)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| SET-001 | Settings shall hold business details, opening cash, sales tax, printer, appearance and the warranty. | M | Done |
| SET-002 | The app shall back up automatically on start, every 3 hours and on close, keep 30, and copy to an optional second folder. | M | Done |
| SET-003 | The owner shall be able to back up now, restore (with a before-restore backup and restart) and export everything as a zip. | M | Done |
| SET-004 | The app shall need a licence key per PC; without one it opens read-only, with backups still working. | M | Done |
| SET-005 | The app shall check for updates daily when online, download in the background, back up first and ask to restart. | M | Done |
| SET-006 | The owner shall be able to send support questions offline; they sync when online and replies show as unread. | S | Done |
| SET-007 | Help shall show version, licence, data file, and make a support export zip. | S | Done |
| SET-008 | Optional PIN lock on open and after 15 minutes idle (Brief §6.11). | C | **Not built** (table exists; see [07](07-handover.md) §8) |
| SET-009 | Light, dark and system mode with five accent colours, kept per PC; prints always black on white. | S | Done |

#### EDT · Corrections, undo and the prototype's screens (CR-05, from 0.4.0)
| ID | Requirement | Pri | Status |
|---|---|---|---|
| EDT-001 | The owner shall be able to edit and delete saved bills, returns, purchases, stock sent back, payments, expenses and stock changes, with stock and balances corrected in one transaction. | M | Done |
| EDT-002 | The system shall offer Undo for the last change, for up to 60 seconds. | S | Done |
| EDT-003 | Deleted items shall list what was deleted and put it back; "Delete for good" only stops listing it. | M | Done |
| EDT-004 | The owner shall be able to hold a bill and bring it back. | S | Done |
| EDT-005 | The owner shall be able to change many prices at once; only the typed ones change. | S | Done |

### B4. Non-functional requirements
| ID | Area | Requirement | How it is met / checked |
|---|---|---|---|
| NFR-01 | Performance | App opens in under 3 s; a bill saves in under 300 ms on a 4 GB PC. | Synchronous SQLite in the main process; indexes in [03c](03c-database.md). |
| NFR-02 | Availability | Every feature except updates, support and WhatsApp works with no network. | No network at run time; CSP `connect-src 'self'`; offline e2e. |
| NFR-03 | Integrity | No half-saved sale, ever; stock never below zero. | One transaction per action; CHECK `qty_on_hand >= 0`; WAL; tests in safety.test.ts. |
| NFR-04 | Backup | RPO at most 3 hours of work (worst case, plus a backup on close); RTO under 15 minutes by Restore. | backup.test.ts, e2e restore test. |
| NFR-05 | Security | Electron checklist: context isolation, sandbox, CSP, no navigation, https-only external links; Zod on every call. | [03e Security](03e-security.md). |
| NFR-06 | Audit | Audit rows for prices, products, stop/release, write-offs, supplier money, settings, backups, restores. | audit_log table; tests. |
| NFR-07 | Usability | Keyboard first; 40 px targets; focus rings; labels on all inputs; screen-reader tables for charts. | Design review, e2e uses labels. |
| NFR-08 | Compatibility | Windows 10/11 x64; window minimum 1280×720; one copy at a time. | CI on windows-latest; single-instance lock. |
| NFR-09 | Language | English only, money as `Rs 12,345`, dates as `13 Dec 2026`, Karachi time. | Shared money/dates helpers and tests. |
| NFR-10 | Maintainability | TypeScript strict, lint clean, tests on every push. | CI workflow. |

### B5. External interfaces
| Interface | Direction | Notes |
|---|---|---|
| Barcode scanner | In | Keyboard emulation, ends with Enter. |
| Printers | Out | `webContents.print` (dialog or silent default) and `printToPDF`. |
| GitHub Releases | In (HTTPS) | electron-updater reads `latest.yml` and downloads the installer. |
| SURGICOZ web app | Both (HTTPS) | `POST /api/desktop/support/sync`, authenticated by the licence key. See [03d](03d-api.md). |
| WhatsApp | Out | `https://wa.me/92…` links opened in the browser; text copied to the clipboard. |
| File system | Both | Backups in `Documents\SURGICOZ Backups` and a second folder; Excel and PDF via Save dialogs. |

### B6. Data requirements
Entities and rules are in [03c Database design](03c-database.md). Retention: business data is kept forever (soft deletes only); 30 automatic backups are kept, manual ones are never pruned. Import: first-run seed from `seed-data.json`. Export: Excel reports, price lists, the export-everything zip.

### B7. User stories (examples)
**Story INV-003 / TRC-001.** As the owner, I want to stop sale of a recalled batch and see who bought it, so that I can call those customers the same day.
Acceptance criteria:
- Given batch `B12` of product `P` has stock and was sold to two customers,
- When I open Batch trace for `B12` and press Stop sale,
- Then New sale refuses `B12` of `P`, every batch of `P` numbered `B12` is stopped, and Copy recall list gives both customers with phone numbers.
Priority: Must · Tests: trace.test.ts, stock.spec.ts.

**Story RET-002.** As the owner, I want to mark a returned item as damaged, so that it doesn't go back on the shelf and my profit shows the loss.
Acceptance criteria:
- Given a bill with 3 units of `P` sold,
- When I return 1 unit as Damaged,
- Then the customer is credited, shelf stock is unchanged, the ledger shows a return in and a write-off out, and the report's profit drops by the refund.
Priority: Must · Tests: orders.test.ts, customers-shop.spec.ts.

### B8. Roles and permissions (RBAC)
SURGICOZ Desktop has **one user and no logins** (Brief §1). Access is controlled by the window and the licence, not by roles:

| Action | Owner (main window, licensed) | Owner (main window, no licence) | Customer screen |
|---|---|---|---|
| View all data | Yes | Yes | No (only in-stock items at their price) |
| Create/edit bills, stock, customers, money | Yes | No (read-only) | No |
| Place an order (waiting, no stock or money) | Yes (put on bill) | No | Yes |
| Backups, restore, export | Yes | Backups yes; restore yes | No |
| Support questions, appearance | Yes | Yes | No |
| Settings | Yes | No | No |

The main process enforces this: each IPC call is bound to one page (main or customer) and read-only mode refuses every write except those marked free. See [03d](03d-api.md) §2.

### B9. Glossary
| Term | Meaning |
|---|---|
| Batch | A lot of one product with a batch number and optional expiry, bought at one cost. |
| FEFO | First expiry, first out: sell the batch that expires first. |
| Stop sale / Release | Block or unblock every batch of a product with one batch number. |
| Write off | Take stock out as lost or damaged, with a `write_off` move. |
| Wholesaler | A supplier (`suppliers` in code). |
| Sold for | Line totals before tax, minus discounts and returns. |
| Bought for | Batch cost of the items sold, minus good returns. |
| Past due | Unpaid bill amounts older than 30 days. |
| Paisa | 1/100 rupee; all money is stored as whole paisa. |
| Read-only mode | The app without a valid licence: everything opens, nothing saves (except backups, support, appearance). |
| Customer screen / kiosk | The second window where customers build orders. |
| Warranty | The Drugs Act 1976 s.23 statement on bills. |

### B10. Change requests after sign-off
Any change after signature uses this form, kept in [CHANGELOG](../../CHANGELOG.md) and the decision log ([02](02-plan.md) §7):

| Field | Entry |
|---|---|
| CR number / date | |
| What changes (requirement IDs) | |
| Why | |
| Effect on cost and time | |
| Approved by (client) / date | |

Changes already made after the brief: CR-01 returns condition and Returns page (RET-002, RET-004); CR-02 price list (CAT-001); CR-03 customer screen and orders (CAT-002, CAT-003); CR-04 drug warranty on bills (BILL-003); CR-05 the full prototype (EDT-001 to EDT-005).

---
Change log: 1.1 (23 Dec 2026) CR-05, EDT requirements, BR-08, BR-12, BR-18, BR-19. 1.0 (15 Dec 2026) first version; IDs added to the brief's requirements; CR-01 to CR-04 recorded.
