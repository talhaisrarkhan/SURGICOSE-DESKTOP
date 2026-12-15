# 03a · UI/UX design

Version 1.0 · 15 Dec 2026 · Phase 3a (Design) · Status: approved (prototype), built

The approved clickable prototype is [prototype-SURGICOZ.html](../prototype-SURGICOZ.html). The full design system (colour tokens, accents, chart rules, shapes) is Brief §9 and lives in code in `src/renderer/src/styles.css`. This document records the UX decisions around it.

## 1. User personas

**The owner (primary).** Runs the shop alone most of the day. Knows every product and customer by name, not by code. Busy at the counter, often with a customer waiting. Comfortable with WhatsApp and a phone, less so with forms. Needs: a bill in under a minute, the balance of any customer in two clicks, no data loss when the power goes.

**Counter helper (occasional).** Uses New sale only. Scans items and takes cash. Needs: one obvious screen, a scanner that just works, no way to break settings.

**Hospital purchaser (customer).** Orders in bulk on credit and pays monthly, often with income tax deducted. Needs: a correct bill with batch and expiry, the drug warranty, a price list at the hospital price.

**Walk-in customer at the counter.** Wants to see what is in stock and the price. Uses the customer screen on a second display. Needs: big tiles, photos, search, no stock numbers or costs.

## 2. Key user flows

1. **Make a bill:** New sale → choose customer (walk-in by default) → scan or search items (Enter) → adjust qty/price → choose payment → Ctrl+S → bill opens (prints if set) → cart resets.
2. **Receive stock:** Purchases → New purchase order (pre-filled with low stock) → Order → later **Receive** → per line: qty, rate, batch, dates → Save → stock, balance and cost update.
3. **Collect a payment:** Customers → row → Receive payment → amount (and tax deducted for hospitals) → balance after shown live → Save.
4. **Customer return:** bill → Return items (or New sale → Returns → find bill) → qty and condition per line → Save return.
5. **Recall a batch:** Batch trace → scan or type batch → Stop sale → Copy recall list → WhatsApp the customers.
6. **Month end:** Reports → 30 days → Summary → Export to Excel or Copy for WhatsApp.
7. **Customer orders by themselves:** New sale → Customer screen → choose customer → customer adds items → Send order → staff see "Orders (1 waiting)" → Put on the bill → Save.
8. **Recover from a broken PC:** install on the new PC → licence key → Settings → Backup → Restore → pick newest file from the USB/cloud folder → app restarts with the data.

## 3. Sitemap / information architecture

```
Sidebar (always visible, in this order)
├── Dashboard ............ tiles, 30-day chart, Today's work, low stock, latest bills
├── New sale (badge: waiting orders)
│   ├── Orders modal / Customer screen modal
│   ├── Returns (/returns)
│   └── Bill (/bills/:id) → Return items modal
├── Inventory ............ tabs All / Low / Expiring / Expired / High demand
│   ├── Product detail modal → Stock ledger (/inventory/ledger/:id), Labels
│   ├── Add/Edit product, Categories modal
│   └── Price list (/price-list)
├── Purchases ............ wholesaler cards, purchase orders, returned to wholesalers
│   └── Pay / Refund / Return stock / Receive / New PO modals
├── Customers ............ list → detail (statement, reminder, price list) → Receive payment
├── Batch trace .......... search, stopped batches, batch view → Labels (/trace/labels)
├── Reports .............. period tabs, Summary / Items / Customers / Bills / Money
├── Support (badge: unread replies) ... questions, conversation
├── Settings ............. Business, Sales tax, Appearance, Backup, Warranty, Printer
├── Help (/help) ......... About, updates, support export
└── Footer: Appearance popover
Licence page (/licence) when no valid key
Customer screen: separate window (customer.html)
```

## 4. Wireframes and mockups
- Low-fidelity layout was agreed directly in the clickable prototype (no separate grey-box stage).
- High-fidelity: the prototype plus the web app's screens (Brief §1: brief > web app > prototype when they disagree).
- Desktop only: window opens maximised, minimum 1280×720, no phone layout; wide tables scroll inside their card.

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
- **Component names:** `Field`, `Modal`, `Toaster`, `BarChart`, `Barcode`, `StockUi`, `CustomerForm`, `Layout`/`PageHead`, `Appearance`, `BackupCard` in `src/renderer/src/components`.
- **Accessibility:** visible focus rings; every input has a label; 40 px minimum targets; charts have a hidden table; e2e tests find elements by role and label, which keeps this honest.
- **Keyboard:** F2 search, Enter add, Ctrl+S save bill, Ctrl+P print bill, Esc close dialogs.
- **Assets:** icon `build/icon.png`; example product photos `assets/catalog/*.webp` with source and licence in `docs/catalog-image-map.json`.

---
Change log: 1.0 (15 Dec 2026) first version.
