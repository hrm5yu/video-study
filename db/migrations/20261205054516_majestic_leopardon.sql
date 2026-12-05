CREATE TABLE `changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`record_id` text NOT NULL,
	`kind` text NOT NULL,
	`revision` integer NOT NULL,
	`at` text NOT NULL,
	`before` text,
	`after` text NOT NULL,
	FOREIGN KEY (`record_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `changes_record_revision` ON `changes` (`record_id`,`revision`);--> statement-breakpoint
CREATE TABLE `embeddings` (
	`record_id` text PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`vector` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`record_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `entries` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`data` text NOT NULL,
	`review` text NOT NULL,
	`revision` integer NOT NULL,
	`updated_at` text NOT NULL,
	`resume_seconds` integer,
	`resume_at` integer DEFAULT 0 NOT NULL,
	`resume_generation` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `links` (
	`a_id` text NOT NULL,
	`b_id` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`a_id`, `b_id`),
	FOREIGN KEY (`a_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`b_id`) REFERENCES `entries`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `links_b` ON `links` (`b_id`);--> statement-breakpoint
CREATE TABLE `playlists` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`video_ids` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
