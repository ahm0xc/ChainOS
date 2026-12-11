CREATE TABLE `project` (
	`id` text PRIMARY KEY,
	`owner_id` text NOT NULL,
	`name` text NOT NULL,
	`slug` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	CONSTRAINT `fk_project_owner_id_user_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `run` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`project_id` text NOT NULL,
	`snapshot_id` text NOT NULL,
	`trigger` text NOT NULL,
	`trigger_node_id` text NOT NULL,
	`parent_run_id` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`input` text,
	`error` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	CONSTRAINT `fk_run_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_run_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_run_snapshot_id_workflow_snapshot_id_fk` FOREIGN KEY (`snapshot_id`) REFERENCES `workflow_snapshot`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_run_parent_run_id_run_id_fk` FOREIGN KEY (`parent_run_id`) REFERENCES `run`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `run_step` (
	`id` text PRIMARY KEY,
	`run_id` text NOT NULL,
	`node_id` text NOT NULL,
	`seq` integer NOT NULL,
	`status` text NOT NULL,
	`input` text,
	`output` text,
	`error` text,
	`started_at` integer NOT NULL,
	`finished_at` integer NOT NULL,
	CONSTRAINT `fk_run_step_run_id_run_id_fk` FOREIGN KEY (`run_id`) REFERENCES `run`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `secret` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`value_encrypted` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_secret_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `storage_entry` (
	`project_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `storage_entry_pk` PRIMARY KEY(`project_id`, `key`),
	CONSTRAINT `fk_storage_entry_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `user_settings` (
	`user_id` text PRIMARY KEY,
	`run_retention_days` integer DEFAULT 14 NOT NULL,
	`max_runs_per_workflow` integer DEFAULT 500 NOT NULL,
	`step_payload_limit_kb` integer DEFAULT 64 NOT NULL,
	`trash_retention_days` integer DEFAULT 30 NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_user_settings_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workflow` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`name` text NOT NULL,
	`draft_graph` text NOT NULL,
	`draft_revision` integer DEFAULT 0 NOT NULL,
	`published_snapshot_id` text,
	`is_active` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`deleted_at` integer,
	CONSTRAINT `fk_workflow_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_workflow_published_snapshot_id_workflow_snapshot_id_fk` FOREIGN KEY (`published_snapshot_id`) REFERENCES `workflow_snapshot`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_snapshot` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`hash` text NOT NULL,
	`graph` text NOT NULL,
	`version` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_workflow_snapshot_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `workflow_trigger` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`node_id` text NOT NULL,
	`type` text NOT NULL,
	`token` text NOT NULL UNIQUE,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_workflow_trigger_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `project_owner_slug_idx` ON `project` (`owner_id`,`slug`) WHERE "project"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX `project_owner_idx` ON `project` (`owner_id`);--> statement-breakpoint
CREATE INDEX `run_workflow_idx` ON `run` (`workflow_id`,`id`);--> statement-breakpoint
CREATE INDEX `run_project_idx` ON `run` (`project_id`,`id`);--> statement-breakpoint
CREATE INDEX `run_unfinished_idx` ON `run` (`status`,`id`) WHERE "run"."status" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX `run_step_run_seq_idx` ON `run_step` (`run_id`,`seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `secret_project_name_idx` ON `secret` (`project_id`,`name`);--> statement-breakpoint
CREATE INDEX `workflow_project_updated_idx` ON `workflow` (`project_id`,`updated_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_snapshot_workflow_hash_idx` ON `workflow_snapshot` (`workflow_id`,`hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_trigger_workflow_node_idx` ON `workflow_trigger` (`workflow_id`,`node_id`);