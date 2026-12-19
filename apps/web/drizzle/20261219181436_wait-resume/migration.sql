CREATE TABLE `run_checkpoint` (
	`run_id` text PRIMARY KEY,
	`node_id` text NOT NULL,
	`wait` text NOT NULL,
	`state_encrypted` text NOT NULL,
	`payload` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_run_checkpoint_run_id_run_id_fk` FOREIGN KEY (`run_id`) REFERENCES `run`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `run` ADD `wait_until` integer;--> statement-breakpoint
ALTER TABLE `run` ADD `outcome_encrypted` text;--> statement-breakpoint
CREATE INDEX `run_waiting_idx` ON `run` (`wait_until`) WHERE "run"."status" = 'waiting';--> statement-breakpoint
CREATE INDEX `run_parent_idx` ON `run` (`parent_run_id`);