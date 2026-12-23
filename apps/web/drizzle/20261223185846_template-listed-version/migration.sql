ALTER TABLE `template` ADD `listed_version_id` text;--> statement-breakpoint
DROP INDEX `template_directory_idx`;--> statement-breakpoint
CREATE INDEX `template_directory_idx` ON `template` (`is_shared`,`wants_listing`,`id`);--> statement-breakpoint
UPDATE `template` SET `listed_version_id` = (SELECT `template_version`.`id` FROM `template_version` WHERE `template_version`.`template_id` = `template`.`id` AND `template_version`.`review_status` = 'approved' ORDER BY `template_version`.`version` DESC LIMIT 1);
