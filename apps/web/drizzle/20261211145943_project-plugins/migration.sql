CREATE TABLE `installed_plugin` (
	`id` text PRIMARY KEY,
	`project_id` text NOT NULL,
	`plugin` text NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`values_encrypted` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_installed_plugin_project_id_project_id_fk` FOREIGN KEY (`project_id`) REFERENCES `project`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `workflow_trigger` ADD `activation` text;--> statement-breakpoint
CREATE UNIQUE INDEX `installed_plugin_project_name_idx` ON `installed_plugin` (`project_id`,`name`);