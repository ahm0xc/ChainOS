ALTER TABLE `run` ADD `source_run_id` text REFERENCES run(id) ON DELETE SET NULL;--> statement-breakpoint
CREATE INDEX `run_source_idx` ON `run` (`source_run_id`);