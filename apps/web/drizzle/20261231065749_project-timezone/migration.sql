ALTER TABLE `project` ADD `timezone` text;--> statement-breakpoint
UPDATE `project` SET `timezone` = 'UTC';