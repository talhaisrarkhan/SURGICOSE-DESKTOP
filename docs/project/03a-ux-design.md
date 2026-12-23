# 03a · UI/UX design

Version 1.0 · 15 Dec 2026 · Phase 3a (Design) · Status: approved (prototype), built

The approved clickable prototype is [prototype-SURGICOZ.html](../prototype-SURGICOZ.html). The full design system (colour tokens, accents, chart rules, shapes) is Brief §9 and lives in code in `src/renderer/src/styles.css`. This document records the UX decisions around it.

## 1. User personas

**The owner (primary).** Runs the shop alone most of the day. Knows every product and customer by name, not by code. Busy at the counter, often with a customer waiting. Comfortable with WhatsApp and a phone, less so with forms. Needs: a bill in under a minute, the balance of any customer in two clicks, no data loss when the power goes.

**Counter helper (occasional).** Uses New sale only. Scans items and takes cash. Needs: one obvious screen, a scanner that just works, no way to break settings.

**Hospital purchaser (customer).** Orders in bulk on credit and pays monthly, often with income tax deducted. Needs: a correct bill with batch and expiry, the drug warranty, a price list at the hospital price.

**Walk-in customer at the counter.** Wants to see what is in stock and the price. Uses the customer screen on a second display. Needs: big tiles, photos, search, no stock numbers or costs.

## 2. Key user flows

Screen names below follow 0.4.0, which matches the prototype.

1. **Make a bill:** New sale → choose customer (walk-in by default) → scan or search items (Enter) → adjust qty/price → choose payment → Ctrl+S → bill opens (prints if set) → cart resets.
2. **Receive stock:** Purchases → New purchase (or Inventory → Order more → Make purchase order) → it's here, or on the way and later **Receive** → per line: quantity, rate, batch, expiry → Save → stock, balance and cost update.
3. **Collect a payment:** Customers → row → Receive payment → amount (and tax deducted for hospitals) → balance after shown live → Save.
4. **Customer return:** bill → Return items (find it on Bills) → qty and condition per line → Save return.
5. **Recall a batch:** Inventory → Batches and expiry → batch → Stop sale → Copy recall list → WhatsApp the customers.
6. **Month end:** Reports → 30 days → Summary → Export to Excel or Copy for WhatsApp.
7. **Customer orders by themselves:** New sale → Customer screen → choose customer → customer adds items → Send order → staff see "Waiting (1)" → Put on the bill → Save.
8. **Recover from a broken PC:** install on the new PC → licence key → Settings → Backup → Restore → pick newest file from the USB/cloud folder → app restarts with the data.

## 3. Sitemap / information architecture

```
Sidebar (always visible, in this order)
├── Home ................. sold today, 14-day chart, money tiles, what needs attention
├── New sale ............. products, bill, Hold, Waiting, Customer screen
├── Bills ................ tabs Bills / Returns → bill (/bills/:id): print, picture, edit, return, copy, delete
├── Inventory ............ tabs Products / Batches and expiry / Order more / Price list
│   ├── Product (/inventory/:id): stock and prices, batches, stock changes, photo
│   └── Batch trace (/trace) → Labels (/trace/labels)
├── Purchases ............ tabs Purchases / Wholesalers / Sent back
│   └── Purchase, purchase editor, wholesaler (statement, pay, money back, send back)
├── Customers ............ list → customer (statement, receive payment, reminder, price list)
├── Money ................ tabs Expenses / Payments
├── Reports .............. Today / 7 / 30 / 90 days / chosen dates; Summary / Items / Customers / Bills
├── Deleted items
├── Settings, Support, Help
└── Footer: Appearance
Licence page (/licence) when no valid key
Customer screen: separate window (customer.html)
```

## 4. Wireframes and mockups
- Low-fidelity layout was agreed directly in the clickable prototype (no separate grey-box stage).
- High-fidelity: the prototype plus the web app's screens (Brief §1: brief > web app > prototype when they disagree).
- Desktop only: window opens maximised, minimum 1000×720 (from 0.4.0), no phone layout; wide tables scroll inside their card.

## 5. Design system (summary)
- **Fonts:** Manrope (UI), Geist Mono (codes, batch and invoice numbers), bundled with the app.
- **Colour:** CSS variables for page, paper, ink, muted, line, ok, warn, bad; light and dark; accents Crimson (default), Ocean, Emerald, Violet, Amber. The **bad** colour is always red, never the accent.
- **Charts:** fixed series colours by entity (Cash, JazzCash, Bank, Credit = 1–4), 2 px gaps, rounded tops, legend with totals, tooltip, screen-reader table.
- **Shapes:** 12 px buttons, 20 px cards, 24 px modals; primary = ink, accent action = accent colour.
- **Motion:** 250 ms fade-rise, off with reduced motion. Lucide icons at 1.5 px. No emoji.
- **Print:** always black on white.
Full token tables: Brief §9.

## 6. States every screen handles
| State | Pattern |
|---|---|
| Loading | "Loading…" note in place of content |
| Empty | Plain sentence with the next action ("All clear. Nothing urgent today.") |
| Error from main | Toast with the main-process message; the field is marked `aria-invalid` |
| Read-only (no licence) | Yellow bar at the top; save buttons refuse with a message |
| Offline | Support shows "Will send when you're online"; nothing else changes |
| Unsaved bill | Update prompt waits until no bill is open |

## 7. Handoff notes
- **Component names:** `Field`, `Modal`, `Toaster`, `Bars`, `Barcode`, `StockUi`, `CustomerForm`, `Layout`/`PageHead`, `Appearance`, `BackupCard` in `src/renderer/src/components`.
- **Accessibility:** visible focus rings; every input has a label; 40 px minimum targets; charts have a hidden table; e2e tests find elements by role and label, which keeps this honest.
- **Keyboard:** F2 search, Enter add, Ctrl+S save bill, Ctrl+P print bill, Esc close dialogs.
- **Assets:** icon `build/icon.png`; example product photos `assets/catalog/*.webp` with source and licence in `docs/catalog-image-map.json`.

---
Change log: 1.1 (23 Dec 2026) sitemap and flows as in the prototype. 1.0 (15 Dec 2026) first version.
