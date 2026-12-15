# 00 · Project charter and business case

Version 1.0 · 15 Dec 2026 · Phase 0 (Idea) · Status: draft for signature

## 1. Problem statement

Sajjad Surgical Supply in Abbottabad buys surgical goods from wholesalers in Peshawar, Rawalpindi and local markets. It sells them to hospitals, pharmacies and walk-in customers, often on credit. Today the business runs on paper bills and memory:

- Stock, batch numbers and expiry dates are not tracked, so expired stock can be sold and recalls can't be traced.
- Credit given to hospitals and pharmacies, and what the shop owes each wholesaler, are worked out by hand.
- The owner can't see profit, sales or slow payers for a day or a month.
- Power and internet cuts are frequent, so a cloud system would stop billing.

## 2. Vision

> Every bill, stock movement and rupee of Sajjad Surgical Supply is recorded on the shop PC, correctly and instantly, even with no power to the router and no internet.

## 3. Goals and success metrics

| Goal | Metric | Target |
|---|---|---|
| Fast billing | Time to save a bill | Under 300 ms; a 5-item bill made in under 1 minute |
| No sale of expired or recalled stock | Expired or stopped batches sold | 0 (blocked by the app) |
| Know who owes what | Customer and wholesaler balances | Always current; past-due list on the dashboard |
| Know the profit | Daily and period profit | Available any time, in the app, as Excel and as WhatsApp text |
| Never lose data | Backups | Automatic on start, every 3 hours and on close; a second copy on USB or a cloud folder |
| Works offline | Features that need the internet | Only updates, support questions and WhatsApp links |
| No monthly server cost | Hosting cost to the client | Rs 0 a month |

## 4. Scope

**In scope (version 1):** billing (POS) with barcode scanning; bills, printing and PDF; customer returns (back on shelf or damaged); inventory with batches, expiry and photos; wholesalers, purchase orders, receiving, payments, refunds and stock returns; customers, credit, payments and reminders; batch trace, stop sale, recall lists and barcode labels; dashboard and reports with Excel; backups and restore; licence; automatic updates; support questions to the SURGICOZ team; price lists for customers; a customer ordering screen on a second display; the drug warranty on bills.

**Out of scope (version 1):** live FBR invoicing; cloud sync of business data or phone access; more than one PC, user or shop; Mac and Linux builds; automatic SMS or WhatsApp sending; GS1 manufacturer barcodes; data migration to the web version. See [02 Plan](02-plan.md) §3 and Brief §13.

## 5. Stakeholders

See the register in §8.

## 6. Constraints

- **Platform:** Windows 10 or 11, 64-bit, 4 GB memory, one PC.
- **Network:** must work fully offline.
- **Language:** English only, everywhere (no Urdu or Roman Urdu).
- **Currency and time:** Pakistani rupees; business day in Asia/Karachi.
- **Budget:** no running server cost for the client. The only cloud piece (support questions) runs on the existing SURGICOZ web app.
- **Legal:** the Drugs Act 1976 section 23 warranty printed on bills; data kept on the shop's own PC.

## 7. Assumptions and dependencies

- The client's real products, wholesalers and opening bills come from the 8 Dec 2026 paper bills (`docs/seed-data.json`).
- The owner has a USB drive or a Google Drive or OneDrive folder for the second backup copy.
- A barcode scanner that acts as a keyboard and sends Enter, and any Windows printer.
- The SURGICOZ web app (`surgicoz.vercel.app`) stays online to receive support questions.
- GitHub Releases hosts the installer and updates.

## 8. Stakeholder register

| Name | Role | Interest / influence | What they need from us | Contact |
|---|---|---|---|---|
| Owner, Sajjad Surgical Supply | Sponsor, final approver, only daily user | High / high | Fast billing, correct balances, profit, no data loss | Shop phone 0325-9952487 |
| Counter staff (when present) | Occasional user | Medium / low | Simple bill screen, scanner | Through the owner |
| Hospital and pharmacy buyers | The shop's customers | Medium / low | Correct prices, clear bills with warranty, price lists | Through the owner |
| Warranty signatory | Person named in the drug warranty | Medium / medium | Correct identity details on every bill | Through the owner |
| Talha Israr (SURGICOZ) | Developer, tech lead, support | High / high | Clear requirements, sign-offs, licence key control | GitHub `talhaisrarkhan` |
| Wholesalers | Suppliers | Low / low | Payments recorded correctly | Through the owner |

## 9. Business case (short)

- **Market:** shops like this one use paper, Excel, or general retail POS tools. Those tools don't know batch expiry, hospital vs pharmacy prices or the drug warranty, and the cloud ones stop working without internet.
- **Difference:** made for surgical supply: batch and expiry first, recall tracing, two price lists, hospital tax deduction, and fully offline.
- **Revenue model:** licence per PC (an Ed25519 key tied to the PC), plus a maintenance and support plan (see [07 Handover](07-handover.md) §4). The same app can be licensed to other surgical supply shops.
- **Cost:** development time; GitHub (free); code signing at about USD 10 a month (recommended before selling to other shops); no server cost per shop.
- **Top 3 risks:** data loss on a single PC (backups, second copy); Windows blocking the unsigned installer (code signing); key-person dependency on one developer (this documentation, tests, CI). Full list in [02 Plan](02-plan.md) §5.

## 10. Sign-off

| Name | Role | Signature | Date |
|---|---|---|---|
| | Owner, Sajjad Surgical Supply | | |
| Talha Israr | Developer, SURGICOZ | | |

---
Change log: 1.0 (15 Dec 2026) first version, written after v0.2.1 from the brief and the built app.
