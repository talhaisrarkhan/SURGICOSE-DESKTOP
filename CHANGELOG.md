# Changelog

All releases of SURGICOZ Desktop, newest first. Versions follow semantic versioning. Installers are on [GitHub Releases](https://github.com/talhaisrarkhan/SURGICOSE-DESKTOP/releases).

## [0.4.2] - 23 Dec 2026
### Changed
- **Selling prices never change by themselves.** Buying at a new rate changes only the cost, also for products still marked "estimated price". Leaving a price empty in Edit product keeps the old price.
- Restoring a backup that has no licence, second backup folder or printer keeps the ones set on this PC.
### Added
- For SURGICOZ staff: `pnpm import:web` turns a shop's export from the web app into a backup file, to move it to the desktop app once.

## [0.4.1] - 23 Dec 2026
(0.4.0 was tagged but never published: its Windows test run failed on test clean-up. 0.4.1 is the same app.)

The whole app now looks and works like the approved prototype.
### Added
- **Edit and delete everywhere:** saved bills, returns, purchases, stock sent back, payments, expenses, stock changes, customers, wholesalers and products. Stock and balances are corrected by the difference; the bill keeps its number.
- **Undo** on the message shown after each change (for a few seconds), and a **Deleted items** page to put anything back.
- **Bills** page: every bill with search and filters, and a Returns tab. On a bill: Edit, Make a copy, Save picture, and Copy for WhatsApp with the bill's picture.
- **Hold** a bill and bring it back from **Waiting**. Credit to a person who isn't a hospital or pharmacy.
- **Money** page: shop expenses, and payments with customers and wholesalers.
- **Inventory:** tabs for Batches and expiry, Order more and Price list; **Edit prices** changes many at once; Add stock without a purchase; count the shelf.
- **Purchases** on one page: stock that is here, or on the way and received later. Pages for each wholesaler and customer with a full statement (customers' exports to Excel).
- **Reports** for any dates you choose. **Settings** shows recent changes and the text bill numbers start with.
### Changed
- The Dashboard is now **Home**. Batch trace and labels are reached from Inventory.
- Customers and wholesalers can be deleted with a balance (after a warning); they can be put back.
- A customer may pay more than they owe: the rest is kept as an advance.
### Fixed
- Wide tables no longer push the page sideways in a small window.
### Your data
- Updating changes none of your products, prices, stock, customers or bills. The database only gains empty columns, after an automatic backup. Selling prices change only when you change them, except prices still marked "estimated", which follow the cost until you set the real ones.

## [0.3.0] - 17 Dec 2026
### Changed
- A new install starts with the **product list only**: business details, 4 categories, the 106 products from the 8 Dec bills (names, codes, costs, estimate prices) and the walk-in customer. No starting stock, wholesalers, purchases, payments or example photos.
- PCs installed with an earlier version that were **never used** (no bills, customers, expenses or new stock) lose that starter data automatically on the first start, after a backup. A PC with any real activity is never touched.
- The installer no longer carries the example product photos (smaller download).
### Added
- **Stock in hand now** on the Edit product form for a product with no stock: adds it as opening stock at the cost price (no wholesaler, nothing owed).
### Fixed
- Security: the test-only machine ID override is ignored by the installed app, so a licence key can't be reused on another PC.
- The sales chart with no sales showed "1, 1, 0" on its scale; it now reads 1,000 / 500 / 0.
- Inventory shows "-" instead of "Not recorded" as the next expiry of products with no stock.
### Action needed
- For each product on your shelf: Inventory → **Edit** → **Stock in hand now** (with batch no. and expiry) and set the real prices. Add your wholesalers in Purchases; new stock comes in by receiving purchase orders.

### Added (documentation)
- Full project documentation in `docs/project/` (charter, requirements, plan, design, architecture, database, API, security, development, testing, deployment, handover), CONTRIBUTING, `.env.example`, pull request and bug report templates.

## [0.2.1] - 15 Dec 2026
### Added
- Drug warranty (Drugs Act 1976, section 23) printed at the foot of every bill, with a signature-and-stamp line (CR-04, BILL-003).
- Settings → **Warranty on bills**: name, father's name and CNIC from the identity card, and editable notes.
### Action needed
- Open Settings → Warranty on bills and enter the signatory's details. Until then no warranty prints.

## [0.2.0] - 14 Dec 2026
### Added
- Customer returns ask for each item: **Back on shelf** or **Damaged, write off**; damaged items count as a loss in reports (CR-01).
- **Returns** page: find a bill by number, customer or item; latest returns.
- **Price list** for hospitals, pharmacies or one customer, showing only their price: print, PDF, Excel, WhatsApp (CR-02).
- **Customer screen** on a second display where customers build an order; staff see waiting orders and put them on a bill (CR-03).
### Fixed
- Releases are published once, directly, so installed copies find updates.
- Tests no longer contact the real support server and clean up their temp folders.
### Known issues
- The installer is not code-signed: SmartScreen asks "Run anyway", and Windows 11 Smart App Control blocks it.

## [0.1.0] - 13 Dec 2026
### Added
- First release: New sale with scanning and FEFO, bills with print/PDF/WhatsApp, customer returns; inventory with batches, expiry, photos, categories and stock ledger; wholesalers, purchase orders, receiving, payments, refunds and stock returns; customers with credit, statements, payments with tax deducted and reminders; batch trace, stop sale, recall lists and Code 128 labels; dashboard and reports with Excel; automatic backups, second folder, restore and export; support questions with offline queue; licence key with read-only mode; automatic updates; Help.
