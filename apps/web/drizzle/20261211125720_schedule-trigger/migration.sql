CREATE TABLE `workflow_schedule` (
	`id` text PRIMARY KEY,
	`workflow_id` text NOT NULL,
	`node_id` text NOT NULL,
	`cron` text NOT NULL,
	`timezone` text NOT NULL,
	`next_run_at` integer NOT NULL,
	`last_run_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_workflow_schedule_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_schedule_workflow_node_idx` ON `workflow_schedule` (`workflow_id`,`node_id`);--> statement-breakpoint
CREATE INDEX `workflow_schedule_next_run_idx` ON `workflow_schedule` (`next_run_at`);