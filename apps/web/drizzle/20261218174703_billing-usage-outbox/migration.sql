CREATE TABLE `billing_usage_event` (
	`run_id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_billing_usage_event_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `billing_account` ADD `synced_at` integer;--> statement-breakpoint
CREATE INDEX `billing_usage_event_created_idx` ON `billing_usage_event` (`created_at`);