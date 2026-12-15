ALTER TABLE `settings` ADD `warranty_name` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `warranty_father` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `warranty_cnic` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `warranty_notes` text DEFAULT 'Expiry will be accepted up to 6 months before the expiry date.
We must be told about expiring stock 6 months before expiry.
This warranty does not apply to unani, homeopathic, bio-chemic, herbal or nutraceutical products, or to consumer general trade products.
Please check the stock against the quantities and values printed on this bill and tell us at once about any difference. We cannot accept responsibility afterwards.' NOT NULL;