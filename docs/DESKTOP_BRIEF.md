# Build SURGICOZ Desktop: offline Windows POS and inventory app for a surgical supply business

You are building a production **offline desktop app for Windows** for a real client. It runs on one shop PC, with no server and no internet needed. Read this whole brief before writing code. Then write a short plan, and start Milestone 1.

A finished **web version of SURGICOZ already exists** (Next.js + PostgreSQL, repository `talhaisrarkhan/SURGICOZ`). It is the reference implementation of every business rule in this brief. Section 2.1 says what to reuse from it.

## 1. The client and the goal

- **Client:** Sajjad Surgical Supply, Abbottabad, Pakistan. They buy surgical goods (IV fluids, cannulas, sutures, gloves, dressings, instruments, small equipment) from wholesalers in Peshawar, Rawalpindi and local markets. They sell to hospitals, pharmacies and walk-in customers, often on credit.
- **Product name:** SURGICOZ.
- **Users:** ONE user (the owner) manages everything on ONE Windows PC. There are no roles and no permissions screens. Do not build multi-user or multi-PC features.
- **Why desktop:** the shop has frequent power and internet cuts, and the client wants no monthly server cost. Billing must always work with no internet at all.
- **Language:** English only, everywhere in the UI, messages, bills, exports and WhatsApp text. Do not use Urdu or Roman Urdu words (no "udhaar", "khata" and so on). Use "credit" and "balance". Wholesalers are called "Wholesalers" in the UI (`suppliers` in code).
- **Currency:** Pakistani rupees. Show amounts as `Rs 12,345` (en-US thousands separators, no decimals unless the value has paisa).
- **Dates:** show as `13 Dec 2026`. The business time zone is Asia/Karachi. "Today" means today in Asia/Karachi, never UTC.
- **Reference files:**
  - `docs/prototype-SURGICOZ.html` is the approved clickable prototype. Its screens were designed as a web page; rebuild them as the app's screens.
  - `docs/seed-data.json` holds the client's real products, suppliers, purchases and payments from their 8 Dec 2026 bills.
  - `assets/catalog/*.webp` and `docs/catalog-image-map.json` hold the example product photos, with their source and licence.
  - The web app's screens are the newest visual reference. Where this brief, the web app and the prototype disagree, **this brief wins, then the web app, then the prototype.**

## 2. Tech stack (fixed, do not change without asking)

| Part | Choice |
|---|---|
| Desktop shell | **Electron** (latest stable), with `electron-vite` for the build setup |
| Screens | **React + Vite + TypeScript (`strict`)**, React Router (hash or memory router) |
| Styling | Tailwind CSS v4 with the CSS-variable tokens in section 9. Bundle the fonts (Manrope, Geist Mono) with the app; never load them from the internet |
| Icons | `lucide-react` (1.5px stroke) |
| Database | **SQLite**, via **better-sqlite3**, one file in the user's app-data folder (`app.getPath('userData')/surgicoz.db`) |
| ORM | Drizzle ORM (SQLite dialect) + drizzle-kit migrations, which run automatically when the app starts |
| App logic | Runs in Electron's **main process**, in `src/main/services/*`. The screens never touch the database |
| Screen ↔ logic | A typed IPC API exposed through `preload` with `contextBridge` (`window.api.sales.create(...)` and so on). Use `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true` |
| Validation | Zod, on every IPC call in the main process, even if the screen also checks |
| Excel | ExcelJS, saved with the Windows "Save as" dialog (`dialog.showSaveDialog`) |
| Printing | Electron `webContents.print()` (pick the printer, or a silent default) and `printToPDF` for "Save as PDF" |
| Barcodes | Code 128 set B rendered as SVG. Port the web app's own encoder (`src/lib/code128.ts`); it is already tested against a real scanner decoder |
| Images | `sharp` in the main process, to shrink uploaded photos to WebP (large + thumbnail) |
| Installer | **electron-builder**, NSIS `.exe` for Windows 10/11 x64, with a desktop and Start menu shortcut, "SURGICOZ" app name and icon |
| Updates | `electron-updater` from GitHub Releases (checks only when online, never blocks the app). A manual installer from a USB drive must also work |
| Logs | `electron-log`, written to the app-data folder |
| Tests | Vitest for business logic (run against an in-memory SQLite), Playwright's Electron support for the main flows |
| Package manager | pnpm |

Do not use Next.js, a local web server, Express, Redux, GraphQL, or a cloud database. Do not load anything from the internet at run time: no CDN scripts, fonts or images. The only network calls are the update check, the support sync (section 6.14) and `wa.me` links, and all three fail quietly when offline.

### 2.1 Reuse from the web app (port, don't reinvent)

Copy these pure TypeScript modules from the web repository. Keep their tests, and adapt only what the platform forces:

- `src/lib/money.ts`: paisa helpers, `formatRs`, `formatRsShort`, `parseRupees`, `markupToWholeRupee`, `DEFAULT_MARKUP_PCT`.
- `src/lib/dates.ts`: Karachi day helpers, `formatDate`, `parseDmy`, `isExpired`.
- `src/lib/report.ts`:
  - periods;
  - `summarize`, `itemRows`, `customerRows`, `billRows`, `breakdowns`;
  - `dailySeries` with `byMethod`, `moneyRows`, `whatToDo`, `whatsappReport`;
  - `METHOD_SERIES`.
- `src/lib/code128.ts`, `src/lib/whatsapp.ts`, `src/lib/stock.ts`, `src/lib/appearance.ts` (adapted: see section 6.12).
- `src/domain/report-excel.ts`: the 7-sheet workbook.
- Domain services in `src/domain/*`: sales, customers, purchases, inventory, trace, ledger, expenses, support.
  - Port their rules and their tests from Postgres to SQLite, synchronously.
  - Drop everything about agencies, Row Level Security and the superadmin: this app has one shop.

**Engineering lesson from the web app:** in any raw SQL subquery, always qualify outer columns with the table name, for example `"support_tickets"."id"`. An unqualified `"id"` silently binds to the inner table and gives wrong counts.

## 3. Rules that must never be broken

1. **Money is stored as integers in paisa** (SQLite `INTEGER`). Convert only for display. Never use floats for money.
2. **Every sale, return, stock receipt, stock return and payment runs in ONE SQLite transaction** (`db.transaction(...)`). If any step fails, nothing is saved.
3. **Stock can never go below zero.** Check stock inside the same transaction that takes it, and add a `CHECK (qty_on_hand >= 0)` constraint on batches.
4. **Never hard-delete** these records; use returns, reversals, `deletedAt` or status fields instead, so reports always add up:
   - sales and sale lines;
   - payments and supplier refunds;
   - purchases and supplier returns;
   - stock moves and batches.
5. **Every stock change writes a `stock_moves` row** (reason, quantity, batch, reference). Stock on hand is the sum of moves. Keep a cached quantity on the batch, updated in the same transaction. One function (`moveStock`) is the only way stock changes.
6. **After every change, refresh the affected screens** (React Query invalidation or a small event bus). Stale stock numbers are a serious bug.
7. **All inputs are validated in the main process** with Zod.
8. **Write an `audit_log` row** for:
   - price changes (including automatic cost updates on receive), product edits and deletions;
   - stop-sale and release, write-offs;
   - supplier returns, payments and refunds;
   - settings changes, backups and restores.
9. **Protect the data file.** Use SQLite WAL mode, `synchronous=NORMAL`, and `foreign_keys=ON`. Run an integrity check at start-up. Never let a crash or power cut leave half a sale saved.

## 4. Data model (Drizzle schema)

Use text uuid primary keys, `createdAt`/`updatedAt` timestamps (ISO strings), and `deletedAt` where noted. Store dates as `YYYY-MM-DD` text in Asia/Karachi time. All money columns are paisa integers.

**Settings and catalogue**
- **app_lock**: optional PIN hash (section 6.11).
- **settings** (single row):
  - businessName, address, phone;
  - salesTaxEnabled (default false), salesTaxRateBp (hundredths of a percent, default 1800);
  - openingCash, startDate;
  - invoicePrefix (default `SSS-`), nextInvoiceNo (default 1001), nextPurchaseNo (default 1);
  - backupFolder2 (nullable), printOnSave (bool), defaultPrinter (nullable).
- **categories**: name (unique, case-insensitive among non-deleted rows), icon, sortOrder, deletedAt.
- **products**:
  - sku (unique, case-insensitive), name, categoryId, unit;
  - costPrice, hospitalPrice, pharmacyPrice;
  - minStock, hasExpiry, priceIsEstimate;
  - imageVersion (int), deletedAt.
- **product_images**: productId (primary key), large (BLOB WebP), thumb (BLOB WebP), width, height, sourceUrl (`upload` for the owner's own photo), license, attribution.
- **catalog_images**: key, large, thumb, width, height, sourceUrl, license, attribution. These are the bundled example photos, read-only.

**Wholesalers and purchases**
- **suppliers**: name, address, phone, openingBalance (can be negative: they owe you), deletedAt.
- **purchase_orders**: number (`PO-n`), supplierId, date, status (`ordered` | `received`), billRef, receivedDate.
- **purchase_lines**: purchaseOrderId, productId, qtyOrdered, qtyReceived, rate.
- **supplier_returns**: supplierId, date, total, note. This is stock sent back to a wholesaler.
- **supplier_return_lines**: returnId, batchId, qty (> 0), rate (the batch cost copied at return time).
- **supplier_refunds**: supplierId, date, amount (> 0), method (`cash` | `jazzcash` | `bank`), note. This is money a wholesaler pays back to you.

**Stock**
- **batches**:
  - productId, batchNo (default `Not recorded`), mfgDate, expiryDate (nullable);
  - qtyOnHand (cached, ≥ 0), cost;
  - supplierId (nullable), purchaseOrderId (nullable);
  - status (`ok` | `stopped` | `written_off`).
- **stock_moves**:
  - batchId, qty (non-zero, + or −);
  - reason (`purchase` | `sale` | `return` | `supplier_return` | `write_off` | `adjustment` | `opening`);
  - refTable, refId, note, createdAt.

**Customers and sales**
- **customers**: name, type (`hospital` | `pharmacy` | `walkin`), location, phone, whatsapp, email, openingBalance, isWalkIn, deletedAt. Seed one fixed "Walk-in customer" that cannot be deleted, edited or given credit.
- **sales**: invoiceNo (unique), date, customerId, subtotal, discount, tax, total, paidAtSale (≤ total), paymentMethod (`cash` | `jazzcash` | `bank` | `credit`), note.
- **sale_lines**:
  - saleId, productId, batchId, qty, unitPrice;
  - unitCost (copied from the batch at sale time);
  - lineDiscount (this line's share of the bill discount);
  - lineTax (this line's share of the bill tax).
- **returns**: saleId, customerId, date, total (incl. discount and tax shares), cashRefund, refundMethod, note.
- **return_lines**: returnId, saleLineId, qty, refundAmount, refundNet (before tax, for "Sold for").

**Money and records**
- **payments**:
  - direction (`in` from a customer | `out` to a supplier), customerId or supplierId (a check makes it exactly one);
  - date, amount, taxDeducted (for hospitals that deduct income tax), method, note.
- **expenses**: date, title, amount (> 0), method, deletedAt.
- **support_tickets**:
  - number, subject, topic (`question` | `problem` | `feature` | `account`);
  - status (`open` | `answered` | `closed`), lastMessageAt, ownerSeenAt;
  - remoteId (nullable), syncState (`pending` | `synced`).
- **support_messages**: ticketId, fromAdmin (bool), body (1–4000 characters), createdAt, remoteId (nullable), syncState.
- **backups**: path, sizeBytes, kind (`auto` | `manual` | `before_restore` | `before_update`), createdAt.
- **audit_log**: action, entity, entityId, before (JSON text), after (JSON text), createdAt.

**Indexes:**
- batches(productId, status, expiryDate), batches(lower(batchNo));
- sale_lines(batchId), sales(date);
- payments(customerId), payments(supplierId), payments(date);
- stock_moves(batchId), stock_moves(refTable, refId);
- supplier_returns(supplierId), supplier_refunds(supplierId).

## 5. Business rules

**Prices**
- Each product has a cost price, a hospital price and a pharmacy price.
- Hospital customers are billed at the hospital price. Pharmacies AND walk-in customers are billed at the pharmacy price. There is no counter or retail price.
- The price on a bill line can be edited. If the edited price is below cost, show a red "Below cost" warning but allow it.
- `priceIsEstimate` products show a note that the sale price is an estimate (cost + 15%). Saving the product clears the flag.

**Product cost when stock is received (decided)**
- Receiving sets the product's cost to the **latest rate received**. It is not an average.
- Sale prices stay unchanged. The exception is when `priceIsEstimate` is still true: then both sale prices are recalculated as cost + 15%, rounded to whole rupees.
- If the new cost is higher than a sale price, the receive message names those items ("Check the sale price of …: it is now below cost").
- Profit is never affected, because each batch keeps the cost it was bought at, and sales copy it.

**Batch selection (FEFO)**
- When a product is added to a bill, stock is taken from the batch that expires first. Batches with no expiry go last.
- Never sell from a batch that is expired (expiryDate is today or earlier), `stopped` or `written_off`.
- A bill line can be pinned to one batch, by scanning a batch label or choosing from a batch dropdown. The dropdown only appears when the product has more than one sellable batch.
- If one line needs more than one batch, split it into several sale_lines.

**Customer credit**
- A sale paid by `credit` adds to the customer's balance. The walk-in customer cannot buy on credit.
- An optional "advance received now" amount can be entered on a credit sale.
- Customer balance = openingBalance + Σ(sale total − paidAtSale) − Σ(payments in + taxDeducted) − Σ(return total − cashRefund).
- Past due = unpaid bill amounts older than 30 days. Payments and returns clear the oldest bills first. A positive opening balance counts as the oldest item.
- Ageing buckets: 0–30, 31–60, over 60 days.
- There is no credit limit.
- Customer payments can't exceed the balance. Tax deducted is allowed only for hospitals, and not for the walk-in customer.

**Wholesalers**
- Amount owed = openingBalance + received purchase totals − stock returned (at batch cost) − payments out + refunds received.
  - Below zero means **they owe you**; the card shows "They owe you Rs X".
- **Paying more than you owe is allowed** (an advance). The extra stays as credit with them, and their next bill uses it up. Before saving, the pay form shows "Rs X more than you owe. It stays with them as credit…".
- **Refund from a wholesaler:** only possible when they owe you, and capped at what they owe you.
  - It counts as **money received** in reports, appears in the Money list and Excel as "Wholesaler refund", and adds to cash in hand.
- **Return stock to a wholesaler:**
  - Only from batches that came from that wholesaler, and only up to qtyOnHand. Expired and stopped batches can be returned; written-off ones can't.
  - Each line writes a `supplier_return` stock move. What you owe drops by qty × batch cost.
  - It affects neither profit nor cash.
- **Ageing of what you owe** (0–30, 31–60, over 60 days, counted from receivedDate):
  - Payments and returns clear the oldest received bills first, minus any refunds.
  - A positive opening balance counts as over 60 days.
- **Deleting a wholesaler** is a soft delete. Their history stays, dues still count, and they can be restored. Warn before deleting if you owe them, if they owe you, or if an order is still open.

**Stock and expiry**
- Low stock: sellable stock on hand is below minStock.
- Expiring: a sellable batch with expiry within 90 days.
- Expired batches are blocked from sale automatically, and can be written off (a `write_off` stock move).
- **Stop sale** blocks every batch of that product with the same batch number. **Release** unblocks them.
- Stock value is calculated at batch cost.

**Invoice and order numbers**
- Sequential and gap-free: `SSS-1001`, `SSS-1002`… and `PO-1`, `PO-2`…. Allocate them inside the transaction.

**Sales tax**
- Off by default. When switched on, the bill adds tax at the settings rate, split across lines (`lineTax`), and shows a placeholder box for the FBR invoice number and QR code. The live FBR integration is OUT of scope.

## 6. Screens

The sidebar holds these, in this order:

**Dashboard, New sale, Inventory, Purchases, Customers, Batch trace, Reports, Support, Settings**

The sidebar footer has the **Appearance** button (section 6.12). **Support** shows a red count when unread replies are waiting.

### 6.1 Dashboard
- Header buttons: **Add expense** (date, title, amount, method), **Receive stock**, **New sale** (primary).
- Number tiles, each with a small coloured icon chip:
  - Sales today (with bill count), using series colour 1;
  - Profit today, using series colour 3. It reads "Loss today" in red, with a down-trend icon, when negative;
  - Stock value (at cost, with product count), using series colour 2;
  - Credit to collect (with the past-due amount in red), using series colour 4.
- **Sales chart, last 30 days:** a stacked bar per day, split by payment method (Cash, JazzCash, Bank, Credit). Details in section 9.
  - Clicking a bar opens that day's report.
  - Today is marked by an accent-coloured dot under the bar.
- **Today's work:** up to 4 items. These are:
  - the biggest past-due customer;
  - expired batches on the shelf;
  - batches expiring within 90 days;
  - products below minimum;
  - a backup warning (section 6.13).

  Each item links to the right page or filter. When empty, show "All clear. Nothing urgent today."
- Two cards: **Low stock** (each with an Order button) and **Latest bills**.

### 6.2 New sale (POS)
- Search box: "Search name or scan code". It has autofocus, and **F2** focuses it from anywhere.
- When the user presses Enter (a barcode scanner sends Enter):
  1. If the text matches `SKU/BATCHNO` or a batch number, add that product pinned to that batch.
  2. Else if it exactly matches a SKU, add that product.
  3. Else if exactly one product matches by name, add it.
  4. Otherwise show "No single match. Keep typing."
- Category filter pills, ending with a dashed **Categories** pill that opens category management.
- A product grid: photo thumbnail, name, unit, price for the current customer, and stock left (warning colour when low). Out-of-stock cards are disabled.
- **Cart panel:**
  - Customer dropdown, ending with **+ Add new customer**. Adding one opens the customer form; after saving, that customer is selected and the cart is repriced.
  - Each line has quantity −/+, an editable quantity and price, a batch dropdown when needed, and a line showing which batch and expiry will be used.
  - Subtotal, discount (Rs), tax if enabled, and Total.
  - Payment method: Cash, JazzCash, Bank, plus Credit (with advance) for non-walk-in customers.
  - **Save bill.** It saves, shows the bill, and resets the cart.
- **Ctrl+S** saves the bill. If Settings says so, the bill prints straight away.

### 6.3 Bill view
- A printable A4 invoice with: business name, address and phone; "Bill" (or "Sales tax invoice"); invoice number and date; customer name and location.
- Line table: Item, Batch, Expiry, Qty, Rate, Amount.
- Totals: subtotal, discount, tax, total, paid (and how), and the balance today for credit customers.
- Warranty (added after v0.2.0): the drug warranty under section 23 of the Drugs Act 1976, above the footer: "I, {name} S/O {father} (CNIC {cnic}), a resident of Pakistan carrying on business at {address} under the name of {business}, hereby give this warranty…", then the notes (one per line, editable, standard expiry and discrepancy notes by default) and a signature-and-stamp line. Set in Settings → Warranty on bills (`settings.warranty_*`). Empty name = no warranty printed. The person's details live only in the shop's database, never in the code.
- Footer: "Thank you for your business."
- Buttons: **Print**, **Save as PDF**, **Copy for WhatsApp** (a plain-text bill), **Return items**.
- Printouts always print black on white, whatever the appearance setting.

### 6.4 Returns (from customers)
- Choose quantities per line. A quantity can't exceed sold minus already returned.
- Stock goes back to the same batch.
- Credit is reduced, or a cash refund is recorded for walk-in customers.
- Each line has a condition (added after v0.1.0): **Back on shelf** (as above) or **Damaged, write off**. A damaged line is credited the same way, then written off at once: a `return` move in, a `write_off` move out (both referencing the return), `return_lines.damaged = true`. It never revives a written-off batch. In reports its cost is NOT taken back off "Bought for", so the whole refund comes off profit.
- **Returns page** (`/returns`, a button on New sale): find a bill by number, customer or item (latest 40), with a Return button per bill, and the 15 latest returns (units, damaged units, value, money given back).

### 6.5 Inventory
- Header: **Categories**, **Add product**.
- Search, plus tabs: All, Low (n), Expiring (n), Expired (n), High demand.
- **All** columns: photo, Product (+unit), Code, Batch ("N batches" when several), In stock, Next expiry, Bought at, Sale price (muted with "Estimate" when priceIsEstimate), and **Edit**. Show an "Order more" tag when low.
- **Expiring:** each batch, with a **Stop sale** button.
- **Expired:** each batch, with a **Write off** button.
- **High demand:** the top 10 products by number of bills in the last 30 days.
  - Shows quantity sold, stock left and "stock will last about N days" (highlighted at 15 days or less).
  - Each row has an Order button.
- **Product detail** (click a row):
  - The photo, with **Upload photo** / **Remove photo**. Example photos show "Example photo of this type of product, not this exact brand" with source and licence.
  - Prices and every batch: batch no linking to Batch trace, wholesaler, expiry, life left, qty, status.
  - Buttons: **Stock ledger**, **Labels**, **Order more**, **Edit**.
- **Stock ledger** (a page):
  - Every stock move of the product, oldest to newest, shown newest first.
  - Columns: Date, What, Reference, Batch, In, Out, Balance.
  - "What" is one of: Opening stock, Received, Sold, Customer return, Returned to wholesaler, Written off, Adjustment.
  - Reference links to the PO, bill or return, and shows the wholesaler or customer name. Batch links to Batch trace.
  - Three tiles: Came in, Went out, On hand now (all batches, including blocked ones). The ledger can be printed.

**Product form (add and edit):**
- Name, Code or barcode (unique), Category, Unit, Cost (Rs), Hospital price, Pharmacy price, Minimum stock.
- Add only: **Stock in hand now**.
- **Batch no.** and **Expiry date** (empty means it doesn't expire).
- On edit, the batch number and expiry are applied to all sellable stock of that product. If there is more than one batch, show a note saying so; an empty field leaves the batches unchanged.
- An expiry date in the past saves, but warns that the stock is now blocked.
- If hospital or pharmacy price is empty, default to cost + 15%.

**Units dropdown:** Piece (pc), Box, Packet (pkt), Dozen, Pair, Roll, Bottle, Set, Strip, Tube, Vial, Ampoule, Bag, Kit, Carton, Meter. After those come any custom units already in use, then "Other (type it)".

**Category management (a modal):**
- Rename categories inline, and add new ones (names must be unique).
- Delete a category. If it has products, ask which category to move them to.
- The last category cannot be deleted.

### 6.6 Purchases (wholesalers)
- Header: **Add wholesaler**, **New purchase order**.
- Tiles: You owe wholesalers, **Owed over 60 days** (red when above 0), Wholesalers, Orders waiting.
- **Wholesaler cards** show:
  - name, address and phone;
  - "You owe" (red) or "They owe you";
  - open-order chip;
  - an **ageing bar** (0–30 days in green, 31–60 in amber, over 60 in red), with amounts, when you owe them.

  Card buttons:
  - **Pay** (always available; crimson when you owe them);
  - **Record refund** (only when they owe you; amount pre-filled with what they owe you);
  - **Return stock**, **Edit**, **Delete** (soft, with a confirm modal).

  Deleted wholesalers are listed with **Restore**.
- **Return stock** modal:
  - Lists only that wholesaler's batches with stock, showing item, PO number, batch, expiry ("Expired" in red, "sale stopped"), in stock and cost.
  - Each row has a quantity box and an **All** button.
  - Below the list: date, reason or note, a live "Taken off Rs X", and "After this you will owe…" or "…they will owe you…".
- **Purchase orders** table: number, wholesaler, date, bill no., items, total, status. Open orders have a **Receive** button.
- **Receive:** for each line, enter qty received, rate, batch no (empty saves as "Not recorded"), made-on date and expiry date (both required for expiring products).
  - Reject an expiry date in the past or earlier than the made-on date.
  - Receiving creates batches and stock moves, adds to the wholesaler's balance, and updates product cost (section 5).
- **New purchase order:** pre-filled with low-stock products at twice their minimum stock. Add and remove lines. **Order** buttons elsewhere open it with that product.
- **Returned to wholesalers:** a list of past returns (date, wholesaler, note, units, amount taken off).

### 6.7 Customers
- Search, plus filter All / Hospitals / Pharmacies. Three summary tiles.
- Table columns: Customer (name, type chip, location), Contact, Balance, Past due (red), **Receive payment**.
- **Customer form, and only these fields:** Name, Hospital/Pharmacy switch, Location, Contact number, WhatsApp, Email (validated if filled).
- **Customer detail:**
  - Contact line, with an **Open WhatsApp** link (`https://wa.me/92…`, converting a leading 0 to 92).
  - Balance, Past due, oldest unpaid bill.
  - A statement (date, entry, bill, paid, running balance); click a bill to open it.
  - Buttons: **Edit**, **Copy WhatsApp reminder**, **Receive payment**.
  - Reminder text: "Hello {name}, Your balance with {business} is Rs X, of which Rs Y is past due. Please arrange the payment. Thank you."
- **Receive payment:** amount, "income tax deducted by hospital" (hospitals only), method, date and note. The balance after payment is shown live. The amount can't exceed the balance.

### 6.8 Batch trace
- Search box: "Type or scan a batch number".
- With no search: stopped batches (Release / Write off), and batches in stock with the earliest expiry first, each with a Trace button.
- **For one batch:**
  - Product name.
  - Came from: wholesaler, plus purchase bill number and date.
  - Expiry and status (For sale / Sale stopped / Expired).
  - Still in stock.
  - Sent out: units and number of customers.
  - "Who received this batch": customer, qty (net of returns) and bill numbers.
  - Buttons: **Copy recall list** (plain text for WhatsApp, with phone numbers), **Labels**, and **Stop sale of batch** or **Release for sale**.

### 6.9 Barcode labels
- One label per sellable batch. Each shows the product name, a Code 128 barcode encoding `SKU/BATCHNO`, that text, the batch no, expiry and the pharmacy price.
- The layout is a 3 × 7 grid at 63.5 × 38.1 mm on A4 sticker sheets, or one label per page for a label printer (chosen in the print dialog). The barcode is always black on white.
- Scanning a label on New sale adds that product from that exact batch. Scanning it in Batch trace opens that batch.

### 6.10 Reports
- Period tabs: **Daily, 7 days, 30 days, 90 days**.
- Daily has a date picker (dd/mm/yyyy), Previous / Next / Today buttons, and can't go past today. In daily mode the chart shows the 14 days up to that day.
- Actions: **Print report**, **Copy for WhatsApp**, **Export to Excel**.
- Section tabs: **Summary, Items, Customers, Bills**. Keep the language simple: "Sold for", "Bought for", "Profit". Avoid "COGS", "gross margin" and "net sales".

**Summary**
- One equation row: **Sold for − Bought for − Expenses = Profit**. The profit box is green, or red with "Loss" when negative, and shows the previous period below.
  - Sold for = line totals before tax, minus discounts, minus returns (counted on the return date).
  - Bought for = unitCost × qty of the items sold, minus returned items at their cost.
- Tiles: **Money received** (bills paid + customer payments + wholesaler refunds), New credit given, Total credit to collect.
- The stacked sales-each-day chart (section 9); clicking a bar opens that day.
- "Items that earned the most" (top 5, with a "See all" link).
- "What to do", showing up to 3 items:
  - spent more than earned;
  - sales down versus the previous period;
  - items sold below cost;
  - a single customer making up over 25% of sales;
  - the biggest late payer;
  - credit growing faster than collections;
  - high-demand items low on stock;
  - stock expired or expiring.

**Items:** item, qty, bought at, sold at, profit, sorted by profit, with a total row.

**Customers:** customer, sold for, profit, owes now. Below that, four **coloured composition bars**: Who buys, Where they are, What they buy, How they pay. Each has:
- a 100% bar with 2px gaps;
- a key with a swatch, name, amount and %.

The top 5 parts are coloured in A–Z order (colour follows the name, never the rank). The rest fold into a grey "Other (n)". "How they pay" uses the same method colours as the daily chart.

**Bills:** bill, customer, date, amount, profit, credit. Show the latest 60, with a note that Excel has them all.

**Money:** every money-in and money-out entry: Bill paid, Payment received, Wholesaler refund, Refund, Paid wholesaler, Expense. Cash position = opening cash + all money in − all money out, up to the period end.

**WhatsApp text:** the business name, period, the four profit lines, up to 8 items with qty and profit, money received, new credit, and total credit to collect.

**Excel file** `SURGICOZ <period> report <dates>.xlsx`, with 7 sheets:
1. Summary (now vs previous period, cash position, what to do).
2. Items.
3. Customers.
4. Demographics.
5. Bills (every item on every bill).
6. Credit (owes now, late, ageing 0–30 / 31–60 / over 60 days).
7. Money.

Every sheet needs a title row, a period row, a bold coloured header, frozen header rows (ySplit 3), auto-filter, real Excel SUM formulas in total rows, a `"Rs "#,##0` number format, a `d mmm yyyy` date format, and A4 page setup.

**Print report:** a clean A4 print (or Save as PDF) of all four sections, with the business name, period and print date. Hide the sidebar, buttons and charts. Always print black on white.

### 6.11 Settings
- Business name, address, phone; opening cash before the start date; a sales tax switch and rate.
- **Appearance** card (section 6.12).
- **App lock (optional):** set a 4–6 digit PIN. If set, the app asks for it when it opens and after 15 minutes of no use. "Forgot PIN" is solved by the developer, not in the app.
- **Printer:** the default printer for bills, and whether bills print straight away after saving.
- **Backup** (section 6.13). Also a link to Categories.

### 6.12 Appearance (light, dark, accent colour)
- A popover from the sidebar footer button, and the same panel in Settings.
  - **Mode:** Light / Dark / System. System follows Windows, through Electron `nativeTheme`.
  - **Accent colour** swatches: Crimson (default), Ocean, Emerald, Violet, Amber. The selected one shows a check.
  - The note "Saved on this PC. Printouts always print in black on white."
- Save the choice in a small JSON settings file in userData. Apply it before the first paint, so there's no white flash in dark mode. Also set the window `backgroundColor` to match.
- **The accent colour is not the warning colour:**
  - The accent colours buttons, the active nav item, focus rings and selected options.
  - The **bad** colour is always red, in every accent: loss, past due, expired, below cost, errors.
- Use the token values in section 9.

### 6.13 Backup and restore (critical)
The shop PC holds the only copy of the data, so backups must happen without anyone thinking about it.
- **Automatic backups:** use SQLite's online backup API (`db.backup()`), never a plain file copy while the app is open.
  - One when the app starts, every 3 hours while it's open, and one when it closes.
  - Keep the newest 30 automatic backups.
- **Backup folders:**
  - Always: `Documents\SURGICOZ Backups`.
  - Optional: a second folder chosen in Settings, such as a USB drive or a Google Drive / OneDrive folder.
  - If the second folder is missing, skip it quietly and show a warning badge in Settings.
- **Dashboard warning:** a red line in Today's work if the last backup to the second folder is more than 3 days old.
- **Settings → Backup:** last backup time and place, **Back up now**, **Open backup folder**, **Choose second folder**.
- **Restore:** pick a file, check it's a valid SURGICOZ database, take a `before_restore` backup, replace the data, then restart the app.
- **Before every update or migration,** take a `before_update` backup automatically.
- **Export everything:** one button that saves a zip with the database and an Excel copy of all tables.

### 6.14 Support (questions to the SURGICOZ team)
- **Support** screen: **Ask a question**.
  - Topic: Question / Something isn't working / Idea or request / Account or billing.
  - Subject (max 120 characters) and message (max 4000).
  - "Our reply appears on this Support page. Don't send passwords."
- A list of the owner's questions: #number, subject, "New reply" chip, last message, status (Waiting for SURGICOZ / Answered / Closed) and date.
- Opening a question shows the conversation: your messages on one side, "SURGICOZ support" on the other, with Karachi time. Below it:
  - a reply box;
  - **Mark as sorted**, which closes the question. Writing again reopens it.
- **Works offline:** questions and replies are saved locally first, with a "Will send when you're online" chip.
  - When online, a background sync (on start, every 10 minutes, and right after sending) does two things: POSTs pending messages to the SURGICOZ support service, and pulls new replies.
  - The sidebar badge counts unread replies. Sync failures are silent and retried.
- **Support service:** the existing SURGICOZ web app (base URL in the app config, for example `https://surgicoz.vercel.app`). Its superadmin already answers questions at `/admin/support`.
  - Add a small HTTPS API to the web repo: `POST /api/desktop/support/sync`.
  - It authenticates with the licence key (verified with the same Ed25519 public key) and maps each licensed PC to an agency entry "Desktop: {business name}".
  - Desktop questions then appear in the same superadmin inbox, and replies flow back.
  - Spam caps (enforced on the server): 15 unresolved questions, 20 new questions a day.
  - Build this as its own milestone and list the web-repo change separately.

### 6.15 Licence and help
- **Licence key:** on first run, show the PC's machine ID (a hash of `node-machine-id`) and ask for a licence key.
  - The key is an Ed25519 signature of the machine ID plus the business name, checked with a public key built into the app.
  - Add `scripts/make-licence.ts`, which signs a machine ID with the private key read from a file outside the repo. Never commit the private key.
  - If the key is missing or wrong, the app still opens all data read-only and can make backups, but can't save new bills or other changes. It must never lock the owner out of their data.
- **Help → Support export:** zips the newest backup and the log files to the Desktop.
- **Help → About:** app version, licence status, data file location.

### 6.16 Price list for customers (added after v0.1.0)
- `/price-list`, from Inventory and from a customer's detail. For hospitals, for pharmacies and walk-in, or for one customer (their type decides the price).
- Shows ONLY the price that customer type pays (§5). The main process sends this page no cost, no other price and no stock count; only "in stock" yes/no.
- Category filter, "Only items in stock", "Show photos". Print, Save as PDF, Export to Excel (one sheet: Category, Item, Code, Unit, Price, Stock), Copy for WhatsApp, and "WhatsApp <customer>" (copies, then opens their chat).

### 6.17 Customer screen and customer orders (added after v0.1.0)
- A second window on the shop PC (full screen on a second display when there is one), opened from New sale for one customer (or walk-in).
- Its own page (`customer.html`) and preload (`window.kiosk`: the product list and "send order" only). Every other call from that page is refused by the main process, and the app's page can't call the customer screen's calls.
- Shows in-stock items at that customer's price, with photos, search and categories. Quantity is capped at what can be sold; the count itself is not shown. Walk-in customers must write a name.
- Orders (`customer_orders`, `customer_order_lines`) are priced by the main process, numbered 1, 2, 3…, and move no stock and no money. Status: waiting, billed (with the sale id), cancelled (never deleted).
- Staff see "Orders (n waiting)" on New sale and a badge on the nav; the taskbar button flashes when one arrives. **Put on the bill** loads it into the cart at today's prices for that customer (credit for named customers). Saving the bill marks the order billed in the same transaction; an order can make only one bill.

## 7. Seed data

**Changed after v0.2.1 (client decision, 17 Dec 2026):** the installed app loads only the settings, the 4 categories, the 106 products (estimate prices) and the walk-in customer. No stock, wholesalers, purchases, payments or example photos: the shop enters its own. PCs installed earlier whose starter data was never used are cleaned at start-up (after a `before_update` backup); a PC with any real activity is never touched. The full list below is still loaded by the tests and `pnpm seed:demo`.

**First run (full starter data, tests and demo only):** when there is no database yet, create it, run migrations, and load the bundled `docs/seed-data.json`:
- **Categories:** Instruments, Injection & IV, Dressing & disposables, Equipment.
- **Products:** all 106. hospitalPrice = pharmacyPrice = round(cost × 1.15) to whole rupees. Set `priceIsEstimate = true`.
- **Example photos:** load the 19 example photo types from `assets/catalog` into `catalog_images`, and give each product its photo using `docs/catalog-image-map.json`, with attribution.
- **Suppliers:** all 4.
- **Purchase orders:** all 5 as received on 2026-12-08, using `billNo` as billRef. Each line creates a batch "Not recorded" with expiry null and a `purchase` stock move.
- **Supplier payments:** the two cash payments. Sher Zaman Khan's openingBalance is −60000 paisa (the Rs 600 discount).
- **Walk-in customer** and settings: name "Sajjad Surgical Supply", address "Abbottabad, Khyber Pakhtunkhwa", phone "0325-9952487".

Expected balances after seeding: A One Enterprises owes Rs 1,161,540; "Wholesaler of invoices 26390 and 26396" owes Rs 1,316,080.

Also add `pnpm seed:demo`, which creates a separate demo database with 60 days of fake sales and customers. It must never touch the real data file and must never ship in the installer.

## 8. Non-functional requirements

- **Computer:** Windows 10 or 11, 64-bit, 4 GB RAM. The app opens in under 3 seconds, and a bill saves in under 300 ms.
- **Fully offline:** every feature works with the network cable unplugged. Only updates, support sync and WhatsApp links use the internet, and all fail quietly.
- **Window:** opens maximised, with a minimum size of 1280×720. The sidebar is always visible; no phone layout. Wide tables scroll inside their own box.
- **Keyboard first:** F2 for New sale search, Enter to add a scanned item, Ctrl+S to save the bill, Esc to close dialogs, Ctrl+P to print the open bill.
- **One copy only:** `app.requestSingleInstanceLock()`.
- **Accessibility:** visible focus rings, labels on every input, 40px minimum click targets. Every chart also has a screen-reader table.
- **Security:** follow Electron's security checklist:
  - context isolation, sandbox, no `remote`;
  - a strict CSP;
  - block navigation and new windows;
  - open external links only through `shell.openExternal`, only for `https://` links.

## 9. Design system (Crimson Noir, light and dark)

All colours are CSS variables, so mode and accent switch at run time. Tailwind maps utilities to them (`bg-paper`, `text-ink`, `text-muted`, `border-line`, `bg-accent`, `text-bad` and so on).

**Fonts:** Manrope (200–800) for UI and headings; Geist Mono (300–600) for codes, batch numbers, invoice numbers and small uppercase labels.

**Light mode (default):**

| Token | Value |
|---|---|
| page | `#F6F6F8` |
| paper (cards) | `#FFFFFF` |
| ink | `#0A0A0A` |
| on-ink | `#FFFFFF` |
| muted | `#5C5C62` |
| line | `rgba(10,10,10,.11)` |
| soft | `rgba(10,10,10,.045)` |
| ok | `#0B6B5B` |
| warn | `#8F5400` |
| bad | `#C81E3A` |
| chart grey | `#CFCFD4` |

**Dark mode:**

| Token | Value |
|---|---|
| page | `#050303` |
| paper | `#111010` |
| ink | `#F4F4F5` |
| on-ink | `#0A0A0A` |
| muted | `#A3A2A2` |
| lines | white at 10% |
| ok | `#3FBFA8` |
| warn | `#F0A35A` |
| bad | `#FF5C72` |
| chart grey | `#3A3A40` |

**Accent colours.** White text on every accent is at least 4.5:1 contrast.

| Accent | Light | Dark (ink) |
|---|---|---|
| Crimson (default) | `#D81F3C`, hover `#B81833` | `#E0243F` (`#FF6B81`) |
| Ocean | `#1F6FD1` | `#2563EB` (`#7AA7FF`) |
| Emerald | `#0F7A5A` | `#0F7F5E` (`#4FD1A5`) |
| Violet | `#6D45D9` | `#7651E0` (`#B39DFF`) |
| Amber | `#B45309` | `#B45309` (`#FBBF24`) |

**Chart series colours** (fixed order; colour follows the entity, never its rank):

| Mode | Values |
|---|---|
| Light | `#257DE0`, `#F47230`, `#00B894`, `#F2A600`, `#EE7FAC`, `#008A17` |
| Dark | `#338CED`, `#E76624`, `#00A888`, `#D28E05`, `#E24D8B`, `#0AAC23` |

Payment methods are always: Cash = 1, JazzCash = 2, Bank = 3, Credit = 4.

**Charts:**
- **Stacked bars:** 2px gaps between segments and bars, 4px rounded tops, dashed recessive gridlines at 50% and 100% of a round maximum (1, 2, 2.5 or 5 × 10ⁿ).
- **Legend:** above the chart, with each series total.
- **Tooltip:** on hover or focus, shown beside the bar (never clipped by the card): date, total, bills, and each method's amount.
- **Accessibility:** a screen-reader table with the same numbers.
- **Text colour:** text uses text colours, never the series colour.

**Shapes:**
- Radius: 12px buttons, 20px cards, 24px modals, pill chips.
- Buttons: primary is solid ink with on-ink text; the accent action (Save bill, Receive, Pay, Save) is the accent colour with white text; outline buttons are paper with a 1px line.
- Active nav item: soft accent background, accent text and border.
- Page titles are 28–40px, weight 500, tracking −0.02em.
- Cards use a 1px line, with no heavy shadows. Number tiles sit in a joined grid with dividing lines.

**Motion and icons:**
- A 250ms fade-rise on page change. Respect `prefers-reduced-motion`.
- Thin line icons only (Lucide, 1.5px). No emoji.

**Logo:** an accent-coloured rounded square with a white bold "S", and the wordmark "SURGICOZ".

**Print:** always black on white. Accent, ok, warn and bad all print as `#0A0A0A`.

## 10. Packaging, installing and updates

- `electron-builder.yml`:
  - Windows NSIS target, x64, app ID `pk.surgicoz.app`, product name "SURGICOZ", icon;
  - per-user install with a folder choice, desktop and Start menu shortcuts;
  - `seed-data.json`, the catalogue photos and the image map as extra resources;
  - rebuild better-sqlite3 and sharp for Electron (`electron-builder install-app-deps`).
- `pnpm dist` builds `SURGICOZ-Setup-<version>.exe`.
- **Code signing is OFF** for now (SmartScreen: "More info → Run anyway"). Leave a clearly marked place in the config for a certificate.
- **Updates:** `electron-updater` from GitHub Releases.
  - Check once a day when online and download in the background.
  - Ask "Restart to update?" only when no bill is open.
  - Take a `before_update` backup first.
- `.github/workflows/release.yml`: on a version tag, build on `windows-latest` and attach the installer to a GitHub Release. `ci.yml`: typecheck, lint and test on every push.
- `docs/INSTALL.md`, step by step:
  - install and get past SmartScreen;
  - enter the licence key;
  - set the backup folder;
  - connect the barcode scanner and test it in Notepad;
  - choose the printer;
  - check the 106 products loaded;
  - make a test bill, then return it;
  - do a test restore;
  - send a test support question.
- `docs/USER_GUIDE.md`: a one-page guide covering:
  - making a bill;
  - receiving stock, paying a wholesaler (including advances), returning stock to a wholesaler and recording their refund;
  - adding a product and its photo, and the stock ledger;
  - collecting a payment;
  - tracing a batch and printing labels;
  - reports and appearance;
  - support and backups.

## 11. Tests (required)

**Vitest:**
- FEFO picking, including skipping expired and stopped batches and splitting across batches.
- The sale transaction never lets stock go negative.
- Customer balance, past due and ageing.
- Supplier balance with returns, payments, advances and refunds:
  - a refund is capped at what they owe you;
  - an advance is used up by the next bill;
  - ageing clears the oldest bills first.
- Return to wholesaler:
  - stock goes down and the balance drops by qty × batch cost;
  - refuses more than in stock, another wholesaler's batch, and a future date;
  - the returns list counts units correctly.
- Receive updates cost:
  - sale prices stay, except estimates, which are recalculated;
  - the same rate changes nothing;
  - a cost above a sale price is flagged.
- Stock ledger running balance and sources.
- Profit with discounts and returns.
- `dailySeries.byMethod` adds up to each day's total.
- Wholesaler refunds count in money received and the Money list.
- Invoice and PO numbers are sequential with no gaps.
- Money helpers (paisa ↔ rupees). Code 128 encoder and checksum.
- Backup creates a valid file, and restore brings the data back exactly.
- A transaction interrupted half-way leaves no partial sale.
- The licence check accepts a valid key and rejects a wrong one, and read-only mode blocks saving.
- Support: a question saved offline is pending, the sync sends it, and a pulled reply marks it unread.

**Playwright with Electron** (against the demo database):
- A cash sale by scanning `SKU/BATCH`, then the print preview opens.
- A credit sale to a hospital uses the hospital price.
- Receive a purchase order with a batch and expiry, and it appears in Inventory.
- Stop sale of a batch, check it can't be sold, then release it.
- A customer return puts stock back in the same batch.
- Return stock to a wholesaler; the ledger shows "Returned to wholesaler".
- Overpay a wholesaler, they show "They owe you", record a refund, and the balance is Rs 0.
- Add, rename and delete a category, moving its products.
- Export the 30-day Excel file and check its 7 sheets and totals.
- Back up now, change data, restore, and the data matches the backup.
- Switch to dark mode and Ocean accent, restart, and the choice is kept.

## 12. Milestones

After each milestone: run the tests, commit with a clear message, and write a short summary of what works and what's left. Stop and ask if something in this brief is unclear or contradicts itself. Don't guess on money or stock rules.

1. **Foundation:**
   - Electron + Vite + React + Tailwind with the security settings, the typed IPC layer, and SQLite with WAL and migrations;
   - porting the shared modules (section 2.1) with their tests;
   - the first-run seed (with photos), the app layout, appearance (light, dark, accent), Settings;
   - `pnpm dist` producing a working installer.
2. **Backup and restore:** automatic and manual backups, the second folder, restore, and the dashboard warning.
3. **Inventory:** products, photos, categories, units, batches, the product form, inventory tabs, product detail, the stock ledger, stock moves.
4. **Purchases:** wholesalers (add, soft delete, restore), pay (with advances), refunds, return stock, ageing, purchase orders, receiving by batch with cost update.
5. **New sale:** the POS screen, scanning, FEFO, batch pinning, credit and payment methods, the sale transaction, bill view, printing, WhatsApp copy, customer returns.
6. **Customers:** list, form, detail statement, payments with tax deducted, reminders.
7. **Batch trace and labels:** the trace page, stop and release, recall list, Code 128 labels, printing.
8. **Dashboard and reports:** tiles with icon chips, the stacked chart, Today's work; reports (all tabs, coloured breakdowns, daily picker, WhatsApp text, Excel, print and PDF).
9. **Support:** the local support screen and offline queue; the sync client; and, in the web repo, the `/api/desktop/support/sync` endpoint so the superadmin inbox shows desktop questions.
10. **Licence, updates and ship:** licence key and read-only mode, auto-update, support export, the Electron Playwright suite green, install guide, user guide, release workflow.

## 13. Out of scope for version 1

- Live FBR digital invoicing.
- Cloud sync of business data, or viewing shop data from a phone. Support messages are the only thing that syncs.
- More than one PC, or multiple users and roles.
- Multiple shops or godowns.
- Mac or Linux builds.
- Automatic SMS or WhatsApp sending.
- Reading manufacturer GS1 barcodes.
- Code signing.
- Offline-to-web data migration. Keep all data access in main-process services so a sync layer can be added later, but don't build it.

## 14. Decisions already made, and open questions

**Decided:**
1. Product cost on receive = the latest rate received (not an average).
2. Paying a wholesaler more than you owe is allowed (an advance).
3. Wholesaler refunds are recorded, capped at what they owe you, and count as money received.
4. Hospitals and walk-in customers: walk-ins pay the pharmacy price and can't buy on credit.

**Open (don't block; use the defaults):**
1. Is the client registered for sales tax? Default: no (the switch is off). If they are a Tier-1 retailer, FBR integration will be needed later.
2. The A One invoice has two versions, Rs 1,161,540 and Rs 1,158,040. The seed uses Rs 1,161,540.
3. The supplier of invoices 26390 and 26396 is not named; the seed calls it "Wholesaler of invoices 26390 and 26396".
4. Some handwritten item names may be misread ("S/Wool", "T/3u", "T/5u", "Green 20+22"). Keep them as they are; the owner can rename them.

Start now: confirm you've read the prototype, the seed data and the web app's `src/lib` and `src/domain`. Then write your plan for Milestone 1 and build it.
