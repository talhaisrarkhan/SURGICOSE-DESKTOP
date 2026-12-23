/**
 * SURGICOZ Desktop database schema (SQLite, one shop, one PC).
 *
 * - Primary keys are text uuids. Timestamps are ISO strings (UTC instants).
 * - Business dates are 'YYYY-MM-DD' text in Asia/Karachi.
 * - Money is integer paisa. Never floats.
 * - Batch stock can never go below zero (CHECK), on top of the checks in moveStock.
 * - Nothing financial is hard-deleted: deletedAt or status columns instead.
 */
import { sql } from "drizzle-orm";
import { blob, check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { DEFAULT_WARRANTY_NOTES } from "../../shared/warranty";

const uuid = () => crypto.randomUUID();
const nowIso = () => new Date().toISOString();

const id = () => text("id").primaryKey().$defaultFn(uuid);
const money = (name: string) => integer(name);
const day = (name: string) => text(name);
const bool = (name: string) => integer(name, { mode: "boolean" });
const bytes = (name: string) => blob(name, { mode: "buffer" });

const timestamps = {
  createdAt: text("created_at").notNull().$defaultFn(nowIso),
  updatedAt: text("updated_at").notNull().$defaultFn(nowIso).$onUpdateFn(nowIso),
};

/* ------------------------------------------------------------- enums */

export const BATCH_STATUS = ["ok", "stopped", "written_off"] as const;
export const CUSTOMER_TYPE = ["hospital", "pharmacy", "walkin"] as const;
export const SALE_METHOD = ["cash", "jazzcash", "bank", "credit"] as const;
export const MONEY_METHOD = ["cash", "jazzcash", "bank"] as const;
export const MOVE_REASON = ["purchase", "sale", "return", "supplier_return", "write_off", "adjustment", "opening"] as const;
export const TICKET_STATUS = ["open", "answered", "closed"] as const;
export const TICKET_TOPIC = ["question", "problem", "feature", "account"] as const;
export const SYNC_STATE = ["pending", "synced"] as const;
export const BACKUP_KIND = ["auto", "manual", "before_restore", "before_update"] as const;
export const ORDER_STATUS = ["waiting", "billed", "cancelled"] as const;

const inList = (col: string, values: readonly string[]) => sql.raw(`"${col}" in (${values.map((v) => `'${v}'`).join(", ")})`);

/* ------------------------------------------------------ settings */

/** Optional PIN that locks the app when it opens and after 15 minutes idle (§6.11). */
export const appLock = sqliteTable("app_lock", {
  id: integer("id").primaryKey(),
  pinHash: text("pin_hash"),
  ...timestamps,
});

/** Single row (id = 1). */
export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    businessName: text("business_name").notNull(),
    address: text("address").notNull().default(""),
    phone: text("phone").notNull().default(""),
    salesTaxEnabled: bool("sales_tax_enabled").notNull().default(false),
    /** Hundredths of a percent: 1800 = 18%. */
    salesTaxRateBp: integer("sales_tax_rate_bp").notNull().default(1800),
    openingCash: money("opening_cash").notNull().default(0),
    /** The day the business started using SURGICOZ (opening cash is "before" this day). */
    startDate: day("start_date").notNull(),
    invoicePrefix: text("invoice_prefix").notNull().default("SSS-"),
    nextInvoiceNo: integer("next_invoice_no").notNull().default(1001),
    nextPurchaseNo: integer("next_purchase_no").notNull().default(1),
    backupFolder2: text("backup_folder2"),
    printOnSave: bool("print_on_save").notNull().default(false),
    defaultPrinter: text("default_printer"),
    /** The licence (§6.15): the business name it was issued for and the Ed25519 signature. */
    licenceBusiness: text("licence_business").notNull().default(""),
    licenceKey: text("licence_key").notNull().default(""),
    /** Server time of the last support pull: replies after it are fetched next time. */
    supportCursor: text("support_cursor"),
    supportSyncedAt: text("support_synced_at"),
    /** The drug warranty on every bill (§6.3): the person giving it, from their identity card. Empty name = no warranty. */
    warrantyName: text("warranty_name").notNull().default(""),
    warrantyFather: text("warranty_father").notNull().default(""),
    warrantyCnic: text("warranty_cnic").notNull().default(""),
    warrantyNotes: text("warranty_notes").notNull().default(DEFAULT_WARRANTY_NOTES),
    ...timestamps,
  },
  (t) => [check("settings_single_row", sql`${t.id} = 1`), check("settings_tax_rate", sql`${t.salesTaxRateBp} between 0 and 10000`)],
);

/* ------------------------------------------------------- catalogue */

export const categories = sqliteTable(
  "categories",
  {
    id: id(),
    name: text("name").notNull(),
    icon: text("icon").notNull().default("package"),
    sortOrder: integer("sort_order").notNull().default(0),
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [uniqueIndex("categories_name_ci_idx").on(sql`lower(${t.name})`).where(sql`${t.deletedAt} is null`)],
);

export const products = sqliteTable(
  "products",
  {
    id: id(),
    sku: text("sku").notNull(),
    name: text("name").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => categories.id),
    unit: text("unit").notNull().default("pc"),
    costPrice: money("cost_price").notNull(),
    hospitalPrice: money("hospital_price").notNull(),
    pharmacyPrice: money("pharmacy_price").notNull(),
    minStock: integer("min_stock").notNull().default(0),
    hasExpiry: bool("has_expiry").notNull().default(true),
    priceIsEstimate: bool("price_is_estimate").notNull().default(false),
    /** Bumped when the picture changes, so cached images refresh. */
    imageVersion: integer("image_version").notNull().default(0),
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("products_sku_ci_idx").on(sql`lower(${t.sku})`),
    index("products_category_idx").on(t.categoryId),
    check("products_prices_nonneg", sql`${t.costPrice} >= 0 and ${t.hospitalPrice} >= 0 and ${t.pharmacyPrice} >= 0 and ${t.minStock} >= 0`),
  ],
);

/** One picture per product: a large WebP and a thumbnail, with where it came from. */
export const productImages = sqliteTable("product_images", {
  productId: text("product_id")
    .primaryKey()
    .references(() => products.id),
  large: bytes("large").notNull(),
  thumb: bytes("thumb").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  /** "upload" for the owner's own photo, else the page it came from. */
  sourceUrl: text("source_url").notNull().default("upload"),
  license: text("license").notNull().default(""),
  attribution: text("attribution").notNull().default(""),
  ...timestamps,
});

/** The bundled example photos, one per product type (e.g. "iv_bag"). Read-only for the app. */
export const catalogImages = sqliteTable("catalog_images", {
  key: text("key").primaryKey(),
  large: bytes("large").notNull(),
  thumb: bytes("thumb").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  sourceUrl: text("source_url").notNull(),
  license: text("license").notNull(),
  attribution: text("attribution").notNull(),
  ...timestamps,
});

/* ---------------------------------------------- wholesalers, purchases */

export const suppliers = sqliteTable("suppliers", {
  id: id(),
  name: text("name").notNull(),
  address: text("address").notNull().default(""),
  phone: text("phone").notNull().default(""),
  /** Owed before using SURGICOZ. Negative = they owe you (e.g. a discount). */
  openingBalance: money("opening_balance").notNull().default(0),
  deletedAt: text("deleted_at"),
  ...timestamps,
});

export const purchaseOrders = sqliteTable(
  "purchase_orders",
  {
    id: id(),
    number: text("number").notNull(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    date: day("date").notNull(),
    status: text("status", { enum: ["ordered", "received"] }).notNull().default("ordered"),
    billRef: text("bill_ref").notNull().default(""),
    receivedDate: day("received_date"),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("purchase_orders_number_idx").on(t.number),
    index("purchase_orders_supplier_idx").on(t.supplierId),
    check("purchase_orders_status", inList("status", ["ordered", "received"])),
  ],
);

export const purchaseLines = sqliteTable(
  "purchase_lines",
  {
    id: id(),
    purchaseOrderId: text("purchase_order_id")
      .notNull()
      .references(() => purchaseOrders.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    qtyOrdered: integer("qty_ordered").notNull(),
    qtyReceived: integer("qty_received").notNull().default(0),
    rate: money("rate").notNull(),
    ...timestamps,
  },
  (t) => [index("purchase_lines_po_idx").on(t.purchaseOrderId), check("purchase_lines_qty_nonneg", sql`${t.qtyOrdered} >= 0 and ${t.qtyReceived} >= 0 and ${t.rate} >= 0`)],
);

/** Stock sent back to a wholesaler. Lowers what you owe by qty × batch cost. */
export const supplierReturns = sqliteTable(
  "supplier_returns",
  {
    id: id(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    date: day("date").notNull(),
    total: money("total").notNull(),
    note: text("note").notNull().default(""),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [index("supplier_returns_supplier_idx").on(t.supplierId), check("supplier_returns_total_nonneg", sql`${t.total} >= 0`)],
);

export const supplierReturnLines = sqliteTable(
  "supplier_return_lines",
  {
    id: id(),
    returnId: text("return_id")
      .notNull()
      .references(() => supplierReturns.id),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id),
    qty: integer("qty").notNull(),
    /** The batch's cost per unit, copied at return time. */
    rate: money("rate").notNull(),
    ...timestamps,
  },
  (t) => [index("supplier_return_lines_return_idx").on(t.returnId), check("supplier_return_lines_valid", sql`${t.qty} > 0 and ${t.rate} >= 0`)],
);

/** Money a wholesaler pays back to you. Counts as money received. */
export const supplierRefunds = sqliteTable(
  "supplier_refunds",
  {
    id: id(),
    supplierId: text("supplier_id")
      .notNull()
      .references(() => suppliers.id),
    date: day("date").notNull(),
    amount: money("amount").notNull(),
    method: text("method", { enum: MONEY_METHOD }).notNull(),
    note: text("note").notNull().default(""),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    index("supplier_refunds_supplier_idx").on(t.supplierId),
    check("supplier_refunds_amount_pos", sql`${t.amount} > 0`),
    check("supplier_refunds_method", inList("method", MONEY_METHOD)),
  ],
);

/* ------------------------------------------------------------ stock */

export const batches = sqliteTable(
  "batches",
  {
    id: id(),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    batchNo: text("batch_no").notNull().default("Not recorded"),
    mfgDate: day("mfg_date"),
    /** Null: no expiry. Sellable only while expiryDate > today (Asia/Karachi). */
    expiryDate: day("expiry_date"),
    /** Cached sum of stock_moves.qty; updated in the same transaction by moveStock. */
    qtyOnHand: integer("qty_on_hand").notNull().default(0),
    cost: money("cost").notNull(),
    supplierId: text("supplier_id").references(() => suppliers.id),
    purchaseOrderId: text("purchase_order_id").references(() => purchaseOrders.id),
    status: text("status", { enum: BATCH_STATUS }).notNull().default("ok"),
    ...timestamps,
  },
  (t) => [
    index("batches_product_status_expiry_idx").on(t.productId, t.status, t.expiryDate),
    index("batches_batch_no_idx").on(sql`lower(${t.batchNo})`),
    check("batches_qty_nonneg", sql`${t.qtyOnHand} >= 0`),
    check("batches_cost_nonneg", sql`${t.cost} >= 0`),
    check("batches_status", inList("status", BATCH_STATUS)),
  ],
);

export const stockMoves = sqliteTable(
  "stock_moves",
  {
    id: id(),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id),
    qty: integer("qty").notNull(),
    reason: text("reason", { enum: MOVE_REASON }).notNull(),
    refTable: text("ref_table"),
    refId: text("ref_id"),
    note: text("note"),
    /** The day the change is for, when staff chose one; else the day it was typed. */
    day: day("day"),
    /** Set when a stock change was deleted. An opposite move (ref_table = 'stock_moves') takes it back. */
    undoneAt: text("undone_at"),
    createdAt: text("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    index("stock_moves_batch_idx").on(t.batchId),
    index("stock_moves_ref_idx").on(t.refTable, t.refId),
    check("stock_moves_qty_nonzero", sql`${t.qty} <> 0`),
    check("stock_moves_reason", inList("reason", MOVE_REASON)),
  ],
);

/* -------------------------------------------------------- customers */

export const customers = sqliteTable(
  "customers",
  {
    id: id(),
    name: text("name").notNull(),
    type: text("type", { enum: CUSTOMER_TYPE }).notNull(),
    location: text("location").notNull().default(""),
    phone: text("phone").notNull().default(""),
    whatsapp: text("whatsapp").notNull().default(""),
    email: text("email").notNull().default(""),
    openingBalance: money("opening_balance").notNull().default(0),
    /** The fixed walk-in customer: can't be deleted, edited or given credit. */
    isWalkIn: bool("is_walk_in").notNull().default(false),
    /** A person, not a shop: `type` stays "pharmacy" (the price they pay), and screens say Person. */
    isPerson: bool("is_person").notNull().default(false),
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("customers_one_walkin_idx").on(t.isWalkIn).where(sql`${t.isWalkIn} = 1`),
    index("customers_type_idx").on(t.type),
    check("customers_type", inList("type", CUSTOMER_TYPE)),
  ],
);

/* ------------------------------------------------------------ sales */

export const sales = sqliteTable(
  "sales",
  {
    id: id(),
    invoiceNo: text("invoice_no").notNull(),
    date: day("date").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    subtotal: money("subtotal").notNull(),
    discount: money("discount").notNull().default(0),
    tax: money("tax").notNull().default(0),
    total: money("total").notNull(),
    paidAtSale: money("paid_at_sale").notNull().default(0),
    paymentMethod: text("payment_method", { enum: SALE_METHOD }).notNull(),
    note: text("note").notNull().default(""),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("sales_invoice_no_idx").on(t.invoiceNo),
    index("sales_date_idx").on(t.date),
    index("sales_customer_idx").on(t.customerId),
    check("sales_amounts_valid", sql`${t.discount} >= 0 and ${t.tax} >= 0 and ${t.paidAtSale} >= 0 and ${t.paidAtSale} <= ${t.total}`),
    check("sales_method", inList("payment_method", SALE_METHOD)),
  ],
);

export const saleLines = sqliteTable(
  "sale_lines",
  {
    id: id(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    batchId: text("batch_id")
      .notNull()
      .references(() => batches.id),
    qty: integer("qty").notNull(),
    unitPrice: money("unit_price").notNull(),
    /** Copied from the batch at sale time so profit never changes later. */
    unitCost: money("unit_cost").notNull(),
    /** This line's share of the bill discount. */
    lineDiscount: money("line_discount").notNull().default(0),
    /** This line's share of the bill tax. */
    lineTax: money("line_tax").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("sale_lines_sale_idx").on(t.saleId), index("sale_lines_batch_idx").on(t.batchId), check("sale_lines_qty_pos", sql`${t.qty} > 0`)],
);

export const returns = sqliteTable(
  "returns",
  {
    id: id(),
    saleId: text("sale_id")
      .notNull()
      .references(() => sales.id),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    date: day("date").notNull(),
    /** Value credited back, incl. its share of discount and tax. */
    total: money("total").notNull(),
    /** Cash handed back (walk-in customers); 0 when it only reduces credit. */
    cashRefund: money("cash_refund").notNull().default(0),
    refundMethod: text("refund_method", { enum: MONEY_METHOD }),
    note: text("note").notNull().default(""),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    index("returns_sale_idx").on(t.saleId),
    index("returns_customer_idx").on(t.customerId),
    index("returns_date_idx").on(t.date),
    check("returns_amounts_valid", sql`${t.total} >= 0 and ${t.cashRefund} >= 0 and ${t.cashRefund} <= ${t.total}`),
  ],
);

export const returnLines = sqliteTable(
  "return_lines",
  {
    id: id(),
    returnId: text("return_id")
      .notNull()
      .references(() => returns.id),
    saleLineId: text("sale_line_id")
      .notNull()
      .references(() => saleLines.id),
    qty: integer("qty").notNull(),
    /** Refund for these units incl. their share of discount and tax. */
    refundAmount: money("refund_amount").notNull(),
    /** Same, before tax (for "Sold for" in reports). */
    refundNet: money("refund_net").notNull(),
    /** Came back damaged: credited to the customer, then written off instead of going back on sale. */
    damaged: bool("damaged").notNull().default(false),
    ...timestamps,
  },
  (t) => [index("return_lines_sale_line_idx").on(t.saleLineId), index("return_lines_return_idx").on(t.returnId), check("return_lines_qty_pos", sql`${t.qty} > 0`)],
);

/* --------------------------------------------------- customer orders */

/**
 * Orders a customer places on the customer screen (a second window on the shop PC). An order
 * moves no stock and no money: it waits until staff open it on New sale and save the bill.
 */
export const customerOrders = sqliteTable(
  "customer_orders",
  {
    id: id(),
    number: integer("number").notNull(),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id),
    /** The name a walk-in customer typed; empty for named customers. */
    name: text("name").notNull().default(""),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ORDER_STATUS }).notNull().default("waiting"),
    saleId: text("sale_id").references(() => sales.id),
    /** "screen": sent from the customer screen. "hold": a bill staff put on hold, kept whole in `cart`. */
    source: text("source", { enum: ["screen", "hold"] }).notNull().default("screen"),
    cart: text("cart"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("customer_orders_number_idx").on(t.number),
    index("customer_orders_status_idx").on(t.status),
    check("customer_orders_status", inList("status", ORDER_STATUS)),
    check("customer_orders_billed_has_sale", sql`(${t.status} = 'billed') = (${t.saleId} is not null)`),
  ],
);

export const customerOrderLines = sqliteTable(
  "customer_order_lines",
  {
    id: id(),
    orderId: text("order_id")
      .notNull()
      .references(() => customerOrders.id),
    productId: text("product_id")
      .notNull()
      .references(() => products.id),
    qty: integer("qty").notNull(),
    /** The price the customer saw when ordering. */
    unitPrice: money("unit_price").notNull(),
    ...timestamps,
  },
  (t) => [index("customer_order_lines_order_idx").on(t.orderId), check("customer_order_lines_qty_pos", sql`${t.qty} > 0`), check("customer_order_lines_price", sql`${t.unitPrice} >= 0`)],
);

/* ------------------------------------------------------------ money */

export const payments = sqliteTable(
  "payments",
  {
    id: id(),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    customerId: text("customer_id").references(() => customers.id),
    supplierId: text("supplier_id").references(() => suppliers.id),
    date: day("date").notNull(),
    amount: money("amount").notNull(),
    /** Income tax a hospital deducted before paying. Clears the balance like cash. */
    taxDeducted: money("tax_deducted").notNull().default(0),
    method: text("method", { enum: MONEY_METHOD }).notNull(),
    note: text("note").notNull().default(""),
    /** In Deleted items: kept, but left out of every total. */
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [
    index("payments_customer_idx").on(t.customerId),
    index("payments_supplier_idx").on(t.supplierId),
    index("payments_date_idx").on(t.date),
    check(
      "payments_party",
      sql`(${t.direction} = 'in' and ${t.customerId} is not null and ${t.supplierId} is null) or (${t.direction} = 'out' and ${t.supplierId} is not null and ${t.customerId} is null)`,
    ),
    check("payments_amounts_valid", sql`${t.amount} >= 0 and ${t.taxDeducted} >= 0 and ${t.amount} + ${t.taxDeducted} > 0`),
    check("payments_method", inList("method", MONEY_METHOD)),
  ],
);

export const expenses = sqliteTable(
  "expenses",
  {
    id: id(),
    date: day("date").notNull(),
    title: text("title").notNull(),
    amount: money("amount").notNull(),
    method: text("method", { enum: MONEY_METHOD }).notNull(),
    deletedAt: text("deleted_at"),
    ...timestamps,
  },
  (t) => [index("expenses_date_idx").on(t.date), check("expenses_amount_pos", sql`${t.amount} > 0`), check("expenses_method", inList("method", MONEY_METHOD))],
);

/* ---------------------------------------------------------- support */

export const supportTickets = sqliteTable(
  "support_tickets",
  {
    id: id(),
    number: integer("number").notNull(),
    subject: text("subject").notNull(),
    topic: text("topic", { enum: TICKET_TOPIC }).notNull(),
    status: text("status", { enum: TICKET_STATUS }).notNull().default("open"),
    lastMessageAt: text("last_message_at").notNull().$defaultFn(nowIso),
    /** When the owner last opened the question; a pulled reply clears it (unread). */
    ownerSeenAt: text("owner_seen_at"),
    remoteId: text("remote_id"),
    syncState: text("sync_state", { enum: SYNC_STATE }).notNull().default("pending"),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("support_tickets_number_idx").on(t.number),
    check("support_tickets_topic", inList("topic", TICKET_TOPIC)),
    check("support_tickets_status", inList("status", TICKET_STATUS)),
    check("support_tickets_subject_len", sql`length(${t.subject}) between 1 and 120`),
  ],
);

export const supportMessages = sqliteTable(
  "support_messages",
  {
    id: id(),
    ticketId: text("ticket_id")
      .notNull()
      .references(() => supportTickets.id),
    fromAdmin: bool("from_admin").notNull(),
    body: text("body").notNull(),
    createdAt: text("created_at").notNull().$defaultFn(nowIso),
    remoteId: text("remote_id"),
    syncState: text("sync_state", { enum: SYNC_STATE }).notNull().default("pending"),
  },
  (t) => [index("support_messages_ticket_idx").on(t.ticketId, t.createdAt), check("support_messages_body_len", sql`length(${t.body}) between 1 and 4000`)],
);

/* -------------------------------------------------------- records */

export const backups = sqliteTable(
  "backups",
  {
    id: id(),
    path: text("path").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    kind: text("kind", { enum: BACKUP_KIND }).notNull(),
    createdAt: text("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [index("backups_created_idx").on(t.createdAt), check("backups_kind", inList("kind", BACKUP_KIND))],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    action: text("action").notNull(),
    entity: text("entity").notNull(),
    entityId: text("entity_id"),
    /** JSON text. */
    before: text("before"),
    after: text("after"),
    createdAt: text("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [index("audit_log_entity_idx").on(t.entity, t.entityId), index("audit_log_created_idx").on(t.createdAt)],
);

/**
 * "Delete for good" from Deleted items. The record stays in the data file (financial records
 * are never erased); it only stops being listed. `kind` is a BinKind, `refId` the record.
 */
export const binHidden = sqliteTable("bin_hidden", {
  refId: text("ref_id").primaryKey(),
  kind: text("kind").notNull(),
  createdAt: text("created_at").notNull().$defaultFn(nowIso),
});
