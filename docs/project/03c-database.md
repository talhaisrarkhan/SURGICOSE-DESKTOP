# 03c · Database design

Version 1.1 · 23 Dec 2026 · Phase 3c (Design) · Schema at migration `0004_bin_and_edits` · Status: built

Source of truth: `src/main/db/schema.ts` (Drizzle). Migrations: `drizzle/*.sql`.

## 1. Choice of database
SQLite (better-sqlite3), one file per shop. Money and stock need strict transactions and joins, so a relational database was chosen (the guide's PostgreSQL row), but embedded, because there is no server (ADR-001, ADR-002).

## 2. ERD

```mermaid
erDiagram
  categories ||--o{ products : has
  products ||--o| product_images : "photo"
  products ||--o{ batches : "stock in"
  suppliers ||--o{ batches : "came from"
  suppliers ||--o{ purchase_orders : places
  purchase_orders ||--o{ purchase_lines : has
  purchase_orders ||--o{ batches : "received as"
  products ||--o{ purchase_lines : ""
  batches ||--o{ stock_moves : "ledger"
  suppliers ||--o{ supplier_returns : ""
  supplier_returns ||--o{ supplier_return_lines : has
  batches ||--o{ supplier_return_lines : ""
  suppliers ||--o{ supplier_refunds : ""
  customers ||--o{ sales : buys
  sales ||--o{ sale_lines : has
  batches ||--o{ sale_lines : "sold from"
  products ||--o{ sale_lines : ""
  sales ||--o{ returns : ""
  customers ||--o{ returns : ""
  returns ||--o{ return_lines : has
  sale_lines ||--o{ return_lines : ""
  customers ||--o{ customer_orders : places
  customer_orders ||--o{ customer_order_lines : has
  customer_orders }o--o| sales : "billed as"
  products ||--o{ customer_order_lines : ""
  customers ||--o{ payments : "pays (in)"
  suppliers ||--o{ payments : "paid (out)"
  support_tickets ||--o{ support_messages : has
```

Stand-alone tables: `settings` (one row), `app_lock`, `catalog_images`, `expenses`, `backups`, `audit_log`.

## 3. Conventions
- **Keys:** text UUIDs (`crypto.randomUUID()`), except `settings.id = 1`, `app_lock.id`, `catalog_images.key`, `product_images.product_id`.
- **Timestamps:** `created_at`, `updated_at` as ISO UTC strings.
- **Business dates:** `YYYY-MM-DD` text in Asia/Karachi (`date`, `expiry_date`, `received_date`…).
- **Money:** INTEGER paisa (`money()` helper). Never REAL.
- **Booleans:** INTEGER 0/1.
- **Enums:** TEXT with a CHECK (`inList`).
- **Soft delete:** `deleted_at` on categories, products, suppliers, customers, expenses and, from 0004, sales, returns, payments, purchase orders, supplier returns and refunds. Rows are never removed (BR-12); every total skips deleted ones. Orders are cancelled, not deleted.
- **Stock:** `batches.qty_on_hand` is a cache of Σ `stock_moves.qty`, changed only by `moveStock` in the same transaction (ADR-005).

## 4. Data dictionary

Common columns `id`, `created_at`, `updated_at` are left out below.

### settings (single row, `id = 1`)
| Field | Type | Req | Default | Rules |
|---|---|---|---|---|
| business_name | text | Yes | | 1–120 chars; shown on bills |
| address, phone | text | Yes | `''` | ≤200 / ≤40 chars |
| sales_tax_enabled | bool | Yes | false | |
| sales_tax_rate_bp | int | Yes | 1800 | 0–10000 (hundredths of %) CHECK |
| opening_cash | money | Yes | 0 | ≥ 0 |
| start_date | day | Yes | | Day SURGICOZ started |
| invoice_prefix | text | Yes | `SSS-` | |
| next_invoice_no / next_purchase_no | int | Yes | 1001 / 1 | Allocated inside the transaction |
| backup_folder2 | text | No | | Second backup folder |
| print_on_save / default_printer | bool / text | | false / null | |
| licence_business / licence_key | text | Yes | `''` | Ed25519 key for this PC |
| support_cursor / support_synced_at | text | No | | Sync state |
| warranty_name / warranty_father | text | Yes | `''` | ≤80 chars; empty name = no warranty |
| warranty_cnic | text | Yes | `''` | Empty or `12345-1234567-1` |
| warranty_notes | text | Yes | standard notes | ≤1500 chars, one note per line |

### app_lock
`pin_hash` (text, nullable). Reserved for the optional PIN (SET-008, not built).

### categories
| Field | Type | Req | Rules |
|---|---|---|---|
| name | text | Yes | Unique ignoring case among non-deleted |
| icon | text | Yes | default `package` |
| sort_order | int | Yes | default 0 |
| deleted_at | text | No | Soft delete |

### products
| Field | Type | Req | Rules |
|---|---|---|---|
| sku | text | Yes | Unique ignoring case, including deleted products |
| name | text | Yes | |
| category_id | FK categories | Yes | |
| unit | text | Yes | default `pc`; standard list or custom |
| cost_price, hospital_price, pharmacy_price | money | Yes | ≥ 0 CHECK; default sale prices = cost + 15% |
| min_stock | int | Yes | ≥ 0 |
| has_expiry | bool | Yes | default true |
| price_is_estimate | bool | Yes | Cleared when a sale price is typed |
| image_version | int | Yes | Bumped when the photo changes |
| deleted_at | text | No | Allowed with stock left, after a warning (from 0.4.0) |

### product_images / catalog_images
`large`, `thumb` (BLOB WebP), `width`, `height`, `source_url` (`upload` for own photos), `license`, `attribution`. `catalog_images` is keyed by type (e.g. `iv_bag`) and read-only.

### suppliers (Wholesalers)
`name` (unique ignoring case), `address`, `phone`, `opening_balance` (money, may be negative = they owe you), `deleted_at`.

### purchase_orders / purchase_lines
| Field | Rules |
|---|---|
| number | `PO-n`, unique, gap-free |
| supplier_id, date | Required |
| status | `ordered` → `received` (once) |
| bill_ref, received_date | Wholesaler's bill no.; day received |
| lines: product_id, qty_ordered, qty_received, rate | All ≥ 0 |

### supplier_returns / supplier_return_lines / supplier_refunds
Returns: `supplier_id`, `date`, `total` ≥ 0, `note`; lines: `batch_id`, `qty` > 0, `rate` (batch cost copied). Refunds: `supplier_id`, `date`, `amount` > 0, `method` (cash, jazzcash, bank), `note`.

### batches
| Field | Type | Rules |
|---|---|---|
| product_id | FK | Required |
| batch_no | text | default `Not recorded` |
| mfg_date, expiry_date | day | Null expiry = doesn't expire; sellable only while expiry > today |
| qty_on_hand | int | **CHECK ≥ 0**; cache of moves |
| cost | money | ≥ 0; the cost this batch was bought at |
| supplier_id, purchase_order_id | FK | Nullable (opening stock) |
| status | text | `ok`, `stopped`, `written_off` |

### stock_moves
`batch_id`, `qty` (≠ 0, + in, − out), `reason` (`purchase`, `sale`, `return`, `supplier_return`, `write_off`, `adjustment`, `opening`), `ref_table` + `ref_id` (the source row), `note`, `day` (business date when not today), `undone_at` (a deleted stock change, reversed by another move), `created_at`. Never deleted.

### customers
`name`, `type` (`hospital`, `pharmacy`, `walkin`), `location`, `phone`, `whatsapp`, `email` (validated if filled), `opening_balance`, `is_walk_in` (exactly one row, unique index), `is_person` (credit to a person), `deleted_at` (allowed with a balance, after a warning).

### sales / sale_lines
| Field | Rules |
|---|---|
| invoice_no | `SSS-1001`…, unique, gap-free |
| date, customer_id | Required |
| subtotal, discount, tax, total | money; discount, tax ≥ 0 |
| paid_at_sale | 0 ≤ paid ≤ total CHECK |
| payment_method | `cash`, `jazzcash`, `bank`, `credit` |
| lines: product_id, batch_id, qty > 0, unit_price | |
| unit_cost | Copied from the batch at sale time |
| line_discount, line_tax | This line's share; shares sum exactly to the bill |

### returns / return_lines
Returns: `sale_id`, `customer_id`, `date`, `total` (incl. discount and tax shares), `cash_refund` (0 ≤ refund ≤ total), `refund_method`, `note`. Lines: `sale_line_id`, `qty` > 0 (≤ sold − already returned), `refund_amount`, `refund_net` (before tax), `damaged` (bool).

### customer_orders / customer_order_lines
Orders: `number` (1, 2, 3…, unique), `customer_id`, `name` (walk-in's typed name), `note`, `status` (`waiting`, `billed`, `cancelled`), `sale_id` — CHECK: billed ⇔ sale_id set. `source` (`screen`, or a bill on hold) and `cart` (the held bill as JSON). Lines: `product_id`, `qty` > 0, `unit_price` ≥ 0 (priced by main).

### payments
`direction` (`in` from a customer, `out` to a wholesaler) with exactly one of `customer_id` / `supplier_id` (CHECK `payments_party`), `date`, `amount` ≥ 0, `tax_deducted` ≥ 0 (hospitals only; amount + tax > 0), `method`, `note`.

### expenses
`date`, `title`, `amount` > 0, `method`, `deleted_at`.

### support_tickets / support_messages
Tickets: `number`, `subject` (1–120), `topic`, `status` (`open`, `answered`, `closed`), `last_message_at`, `owner_seen_at`, `remote_id`, `sync_state` (`pending`, `synced`). Messages: `ticket_id`, `from_admin`, `body` (1–4000), `created_at`, `remote_id`, `sync_state`.

### backups
`path`, `size_bytes`, `kind` (`auto`, `manual`, `before_restore`, `before_update`), `created_at`.

### bin_hidden
`ref_id`, `kind`: deleted items no longer listed on the Deleted items page. The records themselves stay.

### audit_log
`action` (e.g. `product.update`, `settings.warranty`), `entity`, `entity_id`, `before` and `after` (JSON text of only the changed fields), `created_at`.

## 5. Indexes
| Table | Index | Used by |
|---|---|---|
| categories | unique lower(name) where not deleted | duplicate check |
| products | unique lower(sku); category_id | scan lookup; filters |
| purchase_orders | unique number; supplier_id | numbering; wholesaler view |
| purchase_lines | purchase_order_id | receive |
| supplier_returns / refunds | supplier_id | balances |
| batches | (product_id, status, expiry_date); lower(batch_no) | FEFO; batch scan and trace |
| stock_moves | batch_id; (ref_table, ref_id) | ledger; trace by source |
| customers | unique is_walk_in where = 1; type | walk-in; filters |
| sales | unique invoice_no; date; customer_id | bill lookup; reports; statements |
| sale_lines | sale_id; batch_id | bills; trace |
| returns | sale_id; customer_id; date | bills; statements; reports |
| return_lines | sale_line_id; return_id | returnable qty |
| customer_orders | unique number; status | waiting list |
| payments | customer_id; supplier_id; date | balances; reports |
| expenses | date | reports |
| support_tickets / messages | unique number; (ticket_id, created_at) | lists |
| backups | created_at | pruning, status |
| audit_log | (entity, entity_id); created_at | history |

## 6. Multi-tenancy
None. One database = one shop (Brief §1). Each PC has its own file and its own licence.

## 7. Migrations and seeding
- Change `schema.ts`, then `pnpm db:generate --name <name>`; commit the SQL and the snapshot in `drizzle/`.
- Migrations run automatically at start-up, after a `before_update` backup when one is pending (`backup.test.ts`).
- Backups from a **newer** schema are refused on restore.

| Migration | Release | Content |
|---|---|---|
| 0000_init | 0.1.0 | All base tables |
| 0001_licence_support | 0.1.0 | Licence and support sync columns |
| 0002_returns_damaged_orders | 0.2.0 | `return_lines.damaged`; customer orders |
| 0003_warranty | 0.2.1 | `settings.warranty_*` |
| 0004_bin_and_edits | 0.4.0 | `deleted_at` on money tables, `stock_moves.day` and `undone_at`, `customers.is_person`, held bills, `bin_hidden`. Adds only; no value is changed (tested) |

**Seed (first run, empty database), from v0.3.0:** settings, 4 categories, 106 products at cost + 15% (estimate) and the walk-in customer; nothing else. The "full" starter (19 example photo types, 4 wholesalers, 5 received purchase orders with "Not recorded" batches, 2 payments) is loaded only by tests and `pnpm seed:demo`. Older PCs whose starter data was never used are cleaned at start-up (`unusedStarterData` / `clearStarterData` in `services/seed.ts`, after a `before_update` backup). `pnpm seed:demo` builds a separate demo file with 60 days of fake data and never touches real data.

## 8. Backup and retention
- Pragmas: WAL, `synchronous=NORMAL`, `foreign_keys=ON`; `integrity_check` at start (shown in Help).
- Online backups with `db.backup()`: on start, every 3 hours, on close; manual any time; before restore and before update.
- Kept: the newest 30 automatic backups; manual backups are never pruned. Each is also copied to the second folder when set.
- Restore: checks the file is a SURGICOZ database of this or an older schema, takes a `before_restore` backup, swaps the file, restarts. Tested in `backup.test.ts` and the e2e suite; do a test restore at go-live ([06](06-deployment.md) §5).
- Business data retention: forever (no hard deletes).

---
Change log: 1.1 (23 Dec 2026) migration 0004. 1.0 (15 Dec 2026) first version at migration 0003.
