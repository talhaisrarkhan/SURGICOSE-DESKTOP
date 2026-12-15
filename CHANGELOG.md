# Changelog

All releases of SURGICOZ Desktop, newest first. Versions follow semantic versioning. Installers are on [GitHub Releases](https://github.com/talhaisrarkhan/SURGICOSE-DESKTOP/releases).

## [Unreleased]
### Added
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
