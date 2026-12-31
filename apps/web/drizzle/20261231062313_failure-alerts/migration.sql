CREATE TABLE `failure_alert_window` (
	`user_id` text PRIMARY KEY,
	`started_at` integer NOT NULL,
	`emails_sent` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_failure_alert_window_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `failure_incident` (
	`workflow_id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`last_run_id` text NOT NULL,
	`opened_at` integer NOT NULL,
	`alerted_at` integer,
	`last_email_at` integer,
	`reminders_sent` integer DEFAULT 0 NOT NULL,
	`failures_since_email` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `fk_failure_incident_workflow_id_workflow_id_fk` FOREIGN KEY (`workflow_id`) REFERENCES `workflow`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_failure_incident_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
ALTER TABLE `user_settings` ADD `failure_emails` integer DEFAULT true NOT NULL;--> statement-breakpoint
CREATE INDEX `failure_incident_user_idx` ON `failure_incident` (`user_id`);