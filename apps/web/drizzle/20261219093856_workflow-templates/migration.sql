CREATE TABLE `template` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`workflow_id` text,
	`token` text NOT NULL UNIQUE,
	`name` text NOT NULL,
	`summary` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text,
	`creator_name` text NOT NULL,
	`requirement_notes` text NOT NULL,
	`is_shared` integer DEFAULT true NOT NULL,
	`wants_listing` integer DEFAULT false NOT NULL,
	`import_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_template_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_template_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `template_version` (
	`id` text PRIMARY KEY,
	`template_id` text NOT NULL,
	`version` integer NOT NULL,
	`graph` text NOT NULL,
	`requirements` text NOT NULL,
	`name` text NOT NULL,
	`summary` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`category` text,
	`creator_name` text NOT NULL,
	`requirement_notes` text NOT NULL,
	`source_hash` text NOT NULL,
	`review_status` text DEFAULT 'none' NOT NULL,
	`review_note` text,
	`review_emailed_at` integer,
	`reviewed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_template_version_template_id_template_id_fk` FOREIGN KEY (`template_id`) REFERENCES `template`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `template_workflow_idx` ON `template` (`workflow_id`) WHERE "template"."workflow_id" is not null;--> statement-breakpoint
CREATE INDEX `template_owner_idx` ON `template` (`owner_id`);--> statement-breakpoint
CREATE INDEX `template_directory_idx` ON `template` (`is_shared`,`wants_listing`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `template_version_template_version_idx` ON `template_version` (`template_id`,`version`);--> statement-breakpoint
CREATE INDEX `template_version_pending_idx` ON `template_version` (`review_status`,`created_at`) WHERE "template_version"."review_status" = 'pending';