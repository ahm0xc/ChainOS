CREATE TABLE `billing_account` (
	`user_id` text PRIMARY KEY,
	`plan` text DEFAULT 'free' NOT NULL,
	`interval` text,
	`polar_subscription_id` text,
	`subscription_status` text,
	`current_period_end` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_billing_account_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `billing_usage` (
	`user_id` text NOT NULL,
	`period` text NOT NULL,
	`runs` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `billing_usage_pk` PRIMARY KEY(`user_id`, `period`),
	CONSTRAINT `fk_billing_usage_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
