CREATE TABLE `app_lock` (
	`id` integer PRIMARY KEY NOT NULL,
	`pin_hash` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`action` text NOT NULL,
	`entity` text NOT NULL,
	`entity_id` text,
	`before` text,
	`after` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity`,`entity_id`);--> statement-breakpoint
CREATE INDEX `audit_log_created_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE TABLE `backups` (
	`id` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`size_bytes` integer NOT NULL,
	`kind` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "backups_kind" CHECK("kind" in ('auto', 'manual', 'before_restore', 'before_update'))
);
--> statement-breakpoint
CREATE INDEX `backups_created_idx` ON `backups` (`created_at`);--> statement-breakpoint
CREATE TABLE `batches` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`batch_no` text DEFAULT 'Not recorded' NOT NULL,
	`mfg_date` text,
	`expiry_date` text,
	`qty_on_hand` integer DEFAULT 0 NOT NULL,
	`cost` integer NOT NULL,
	`supplier_id` text,
	`purchase_order_id` text,
	`status` text DEFAULT 'ok' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "batches_qty_nonneg" CHECK("batches"."qty_on_hand" >= 0),
	CONSTRAINT "batches_cost_nonneg" CHECK("batches"."cost" >= 0),
	CONSTRAINT "batches_status" CHECK("status" in ('ok', 'stopped', 'written_off'))
);
--> statement-breakpoint
CREATE INDEX `batches_product_status_expiry_idx` ON `batches` (`product_id`,`status`,`expiry_date`);--> statement-breakpoint
CREATE INDEX `batches_batch_no_idx` ON `batches` (lower("batch_no"));--> statement-breakpoint
CREATE TABLE `catalog_images` (
	`key` text PRIMARY KEY NOT NULL,
	`large` blob NOT NULL,
	`thumb` blob NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`source_url` text NOT NULL,
	`license` text NOT NULL,
	`attribution` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`icon` text DEFAULT 'package' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `categories_name_ci_idx` ON `categories` (lower("name")) WHERE "categories"."deleted_at" is null;--> statement-breakpoint
CREATE TABLE `customers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`whatsapp` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`opening_balance` integer DEFAULT 0 NOT NULL,
	`is_walk_in` integer DEFAULT false NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "customers_type" CHECK("type" in ('hospital', 'pharmacy', 'walkin'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customers_one_walkin_idx` ON `customers` (`is_walk_in`) WHERE "customers"."is_walk_in" = 1;--> statement-breakpoint
CREATE INDEX `customers_type_idx` ON `customers` (`type`);--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`title` text NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "expenses_amount_pos" CHECK("expenses"."amount" > 0),
	CONSTRAINT "expenses_method" CHECK("method" in ('cash', 'jazzcash', 'bank'))
);
--> statement-breakpoint
CREATE INDEX `expenses_date_idx` ON `expenses` (`date`);--> statement-breakpoint
CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`direction` text NOT NULL,
	`customer_id` text,
	`supplier_id` text,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`tax_deducted` integer DEFAULT 0 NOT NULL,
	`method` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payments_party" CHECK(("payments"."direction" = 'in' and "payments"."customer_id" is not null and "payments"."supplier_id" is null) or ("payments"."direction" = 'out' and "payments"."supplier_id" is not null and "payments"."customer_id" is null)),
	CONSTRAINT "payments_amounts_valid" CHECK("payments"."amount" >= 0 and "payments"."tax_deducted" >= 0 and "payments"."amount" + "payments"."tax_deducted" > 0),
	CONSTRAINT "payments_method" CHECK("method" in ('cash', 'jazzcash', 'bank'))
);
--> statement-breakpoint
CREATE INDEX `payments_customer_idx` ON `payments` (`customer_id`);--> statement-breakpoint
CREATE INDEX `payments_supplier_idx` ON `payments` (`supplier_id`);--> statement-breakpoint
CREATE INDEX `payments_date_idx` ON `payments` (`date`);--> statement-breakpoint
CREATE TABLE `product_images` (
	`product_id` text PRIMARY KEY NOT NULL,
	`large` blob NOT NULL,
	`thumb` blob NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`source_url` text DEFAULT 'upload' NOT NULL,
	`license` text DEFAULT '' NOT NULL,
	`attribution` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`sku` text NOT NULL,
	`name` text NOT NULL,
	`category_id` text NOT NULL,
	`unit` text DEFAULT 'pc' NOT NULL,
	`cost_price` integer NOT NULL,
	`hospital_price` integer NOT NULL,
	`pharmacy_price` integer NOT NULL,
	`min_stock` integer DEFAULT 0 NOT NULL,
	`has_expiry` integer DEFAULT true NOT NULL,
	`price_is_estimate` integer DEFAULT false NOT NULL,
	`image_version` integer DEFAULT 0 NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "products_prices_nonneg" CHECK("products"."cost_price" >= 0 and "products"."hospital_price" >= 0 and "products"."pharmacy_price" >= 0 and "products"."min_stock" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `products_sku_ci_idx` ON `products` (lower("sku"));--> statement-breakpoint
CREATE INDEX `products_category_idx` ON `products` (`category_id`);--> statement-breakpoint
CREATE TABLE `purchase_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`qty_ordered` integer NOT NULL,
	`qty_received` integer DEFAULT 0 NOT NULL,
	`rate` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`purchase_order_id`) REFERENCES `purchase_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "purchase_lines_qty_nonneg" CHECK("purchase_lines"."qty_ordered" >= 0 and "purchase_lines"."qty_received" >= 0 and "purchase_lines"."rate" >= 0)
);
--> statement-breakpoint
CREATE INDEX `purchase_lines_po_idx` ON `purchase_lines` (`purchase_order_id`);--> statement-breakpoint
CREATE TABLE `purchase_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`number` text NOT NULL,
	`supplier_id` text NOT NULL,
	`date` text NOT NULL,
	`status` text DEFAULT 'ordered' NOT NULL,
	`bill_ref` text DEFAULT '' NOT NULL,
	`received_date` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "purchase_orders_status" CHECK("status" in ('ordered', 'received'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_orders_number_idx` ON `purchase_orders` (`number`);--> statement-breakpoint
CREATE INDEX `purchase_orders_supplier_idx` ON `purchase_orders` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `return_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`sale_line_id` text NOT NULL,
	`qty` integer NOT NULL,
	`refund_amount` integer NOT NULL,
	`refund_net` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`return_id`) REFERENCES `returns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_line_id`) REFERENCES `sale_lines`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "return_lines_qty_pos" CHECK("return_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE INDEX `return_lines_sale_line_idx` ON `return_lines` (`sale_line_id`);--> statement-breakpoint
CREATE INDEX `return_lines_return_idx` ON `return_lines` (`return_id`);--> statement-breakpoint
CREATE TABLE `returns` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`customer_id` text NOT NULL,
	`date` text NOT NULL,
	`total` integer NOT NULL,
	`cash_refund` integer DEFAULT 0 NOT NULL,
	`refund_method` text,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "returns_amounts_valid" CHECK("returns"."total" >= 0 and "returns"."cash_refund" >= 0 and "returns"."cash_refund" <= "returns"."total")
);
--> statement-breakpoint
CREATE INDEX `returns_sale_idx` ON `returns` (`sale_id`);--> statement-breakpoint
CREATE INDEX `returns_customer_idx` ON `returns` (`customer_id`);--> statement-breakpoint
CREATE INDEX `returns_date_idx` ON `returns` (`date`);--> statement-breakpoint
CREATE TABLE `sale_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`product_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`unit_cost` integer NOT NULL,
	`line_discount` integer DEFAULT 0 NOT NULL,
	`line_tax` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sale_lines_qty_pos" CHECK("sale_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE INDEX `sale_lines_sale_idx` ON `sale_lines` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sale_lines_batch_idx` ON `sale_lines` (`batch_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_no` text NOT NULL,
	`date` text NOT NULL,
	`customer_id` text NOT NULL,
	`subtotal` integer NOT NULL,
	`discount` integer DEFAULT 0 NOT NULL,
	`tax` integer DEFAULT 0 NOT NULL,
	`total` integer NOT NULL,
	`paid_at_sale` integer DEFAULT 0 NOT NULL,
	`payment_method` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_amounts_valid" CHECK("sales"."discount" >= 0 and "sales"."tax" >= 0 and "sales"."paid_at_sale" >= 0 and "sales"."paid_at_sale" <= "sales"."total"),
	CONSTRAINT "sales_method" CHECK("payment_method" in ('cash', 'jazzcash', 'bank', 'credit'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sales_invoice_no_idx` ON `sales` (`invoice_no`);--> statement-breakpoint
CREATE INDEX `sales_date_idx` ON `sales` (`date`);--> statement-breakpoint
CREATE INDEX `sales_customer_idx` ON `sales` (`customer_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`business_name` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`sales_tax_enabled` integer DEFAULT false NOT NULL,
	`sales_tax_rate_bp` integer DEFAULT 1800 NOT NULL,
	`opening_cash` integer DEFAULT 0 NOT NULL,
	`start_date` text NOT NULL,
	`invoice_prefix` text DEFAULT 'SSS-' NOT NULL,
	`next_invoice_no` integer DEFAULT 1001 NOT NULL,
	`next_purchase_no` integer DEFAULT 1 NOT NULL,
	`backup_folder2` text,
	`print_on_save` integer DEFAULT false NOT NULL,
	`default_printer` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "settings_single_row" CHECK("settings"."id" = 1),
	CONSTRAINT "settings_tax_rate" CHECK("settings"."sales_tax_rate_bp" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE `stock_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`batch_id` text NOT NULL,
	`qty` integer NOT NULL,
	`reason` text NOT NULL,
	`ref_table` text,
	`ref_id` text,
	`note` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "stock_moves_qty_nonzero" CHECK("stock_moves"."qty" <> 0),
	CONSTRAINT "stock_moves_reason" CHECK("reason" in ('purchase', 'sale', 'return', 'supplier_return', 'write_off', 'adjustment', 'opening'))
);
--> statement-breakpoint
CREATE INDEX `stock_moves_batch_idx` ON `stock_moves` (`batch_id`);--> statement-breakpoint
CREATE INDEX `stock_moves_ref_idx` ON `stock_moves` (`ref_table`,`ref_id`);--> statement-breakpoint
CREATE TABLE `supplier_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`supplier_id` text NOT NULL,
	`date` text NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "supplier_refunds_amount_pos" CHECK("supplier_refunds"."amount" > 0),
	CONSTRAINT "supplier_refunds_method" CHECK("method" in ('cash', 'jazzcash', 'bank'))
);
--> statement-breakpoint
CREATE INDEX `supplier_refunds_supplier_idx` ON `supplier_refunds` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `supplier_return_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`return_id` text NOT NULL,
	`batch_id` text NOT NULL,
	`qty` integer NOT NULL,
	`rate` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`return_id`) REFERENCES `supplier_returns`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`batch_id`) REFERENCES `batches`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "supplier_return_lines_valid" CHECK("supplier_return_lines"."qty" > 0 and "supplier_return_lines"."rate" >= 0)
);
--> statement-breakpoint
CREATE INDEX `supplier_return_lines_return_idx` ON `supplier_return_lines` (`return_id`);--> statement-breakpoint
CREATE TABLE `supplier_returns` (
	`id` text PRIMARY KEY NOT NULL,
	`supplier_id` text NOT NULL,
	`date` text NOT NULL,
	`total` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "supplier_returns_total_nonneg" CHECK("supplier_returns"."total" >= 0)
);
--> statement-breakpoint
CREATE INDEX `supplier_returns_supplier_idx` ON `supplier_returns` (`supplier_id`);--> statement-breakpoint
CREATE TABLE `suppliers` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`opening_balance` integer DEFAULT 0 NOT NULL,
	`deleted_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `support_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`ticket_id` text NOT NULL,
	`from_admin` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` text NOT NULL,
	`remote_id` text,
	`sync_state` text DEFAULT 'pending' NOT NULL,
	FOREIGN KEY (`ticket_id`) REFERENCES `support_tickets`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "support_messages_body_len" CHECK(length("support_messages"."body") between 1 and 4000)
);
--> statement-breakpoint
CREATE INDEX `support_messages_ticket_idx` ON `support_messages` (`ticket_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `support_tickets` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`subject` text NOT NULL,
	`topic` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`last_message_at` text NOT NULL,
	`owner_seen_at` text,
	`remote_id` text,
	`sync_state` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "support_tickets_topic" CHECK("topic" in ('question', 'problem', 'feature', 'account')),
	CONSTRAINT "support_tickets_status" CHECK("status" in ('open', 'answered', 'closed')),
	CONSTRAINT "support_tickets_subject_len" CHECK(length("support_tickets"."subject") between 1 and 120)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `support_tickets_number_idx` ON `support_tickets` (`number`);