CREATE TABLE `bin_hidden` (
	`ref_id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `customer_orders` ADD `source` text DEFAULT 'screen' NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_orders` ADD `cart` text;--> statement-breakpoint
ALTER TABLE `customers` ADD `is_person` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `purchase_orders` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `returns` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `sales` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `stock_moves` ADD `day` text;--> statement-breakpoint
ALTER TABLE `stock_moves` ADD `undone_at` text;--> statement-breakpoint
ALTER TABLE `supplier_refunds` ADD `deleted_at` text;--> statement-breakpoint
ALTER TABLE `supplier_returns` ADD `deleted_at` text;