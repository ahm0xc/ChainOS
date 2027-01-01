CREATE TABLE `assistant_conversation` (
	`id` text PRIMARY KEY,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_assistant_conversation_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `assistant_message` (
	`id` text PRIMARY KEY,
	`conversation_id` text NOT NULL,
	`role` text NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`tool_calls` text,
	`tool_call_id` text,
	`tool_status` text,
	`context` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsecond') * 1000 as integer)) NOT NULL,
	CONSTRAINT `fk_assistant_message_conversation_id_assistant_conversation_id_fk` FOREIGN KEY (`conversation_id`) REFERENCES `assistant_conversation`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE `assistant_usage` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`messages` integer DEFAULT 0 NOT NULL,
	CONSTRAINT `assistant_usage_pk` PRIMARY KEY(`user_id`, `day`),
	CONSTRAINT `fk_assistant_usage_user_id_user_id_fk` FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `assistant_conversation_user_idx` ON `assistant_conversation` (`user_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `assistant_message_conversation_idx` ON `assistant_message` (`conversation_id`,`id`);