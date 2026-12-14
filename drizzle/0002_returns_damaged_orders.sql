CREATE TABLE `customer_order_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`product_id` text NOT NULL,
	`qty` integer NOT NULL,
	`unit_price` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `customer_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "customer_order_lines_qty_pos" CHECK("customer_order_lines"."qty" > 0),
	CONSTRAINT "customer_order_lines_price" CHECK("customer_order_lines"."unit_price" >= 0)
);
--> statement-breakpoint
CREATE INDEX `customer_order_lines_order_idx` ON `customer_order_lines` (`order_id`);--> statement-breakpoint
CREATE TABLE `customer_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`number` integer NOT NULL,
	`customer_id` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`sale_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`customer_id`) REFERENCES `customers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "customer_orders_status" CHECK("status" in ('waiting', 'billed', 'cancelled')),
	CONSTRAINT "customer_orders_billed_has_sale" CHECK(("customer_orders"."status" = 'billed') = ("customer_orders"."sale_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_orders_number_idx` ON `customer_orders` (`number`);--> statement-breakpoint
CREATE INDEX `customer_orders_status_idx` ON `customer_orders` (`status`);--> statement-breakpoint
ALTER TABLE `return_lines` ADD `damaged` integer DEFAULT false NOT NULL;