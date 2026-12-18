CREATE TABLE `audit_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_user_id` text,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`metadata` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `backup_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`trigger_type` text NOT NULL,
	`status` text NOT NULL,
	`total_files` integer DEFAULT 0 NOT NULL,
	`total_size_bytes` integer DEFAULT 0 NOT NULL,
	`storage_key` text,
	`error_message` text,
	`created_by` text,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `departments` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`pic_name` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `departments_name_unique` ON `departments` (`name`);--> statement-breakpoint
CREATE TABLE `disposition_recipients` (
	`id` text PRIMARY KEY NOT NULL,
	`disposition_id` text NOT NULL,
	`department_id` text NOT NULL,
	`status` text DEFAULT 'BELUM_DIBACA' NOT NULL,
	`follow_up_note` text,
	`version` integer DEFAULT 1 NOT NULL,
	`read_at` integer,
	`completed_at` integer,
	`updated_by` text,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`disposition_id`) REFERENCES `dispositions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `disposition_recipients_dept_status_idx` ON `disposition_recipients` (`department_id`,`status`);--> statement-breakpoint
CREATE TABLE `dispositions` (
	`id` text PRIMARY KEY NOT NULL,
	`letter_id` text NOT NULL,
	`sender_user_id` text NOT NULL,
	`instruction` text NOT NULL,
	`due_date` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`letter_id`) REFERENCES `letters`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sender_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `document_types` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`badge_color` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_types_normalized_name_unique` ON `document_types` (`normalized_name`);--> statement-breakpoint
CREATE TABLE `file_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`original_filename` text NOT NULL,
	`mime_type` text NOT NULL,
	`original_size_bytes` integer NOT NULL,
	`stored_size_bytes` integer NOT NULL,
	`is_compressed` integer DEFAULT false NOT NULL,
	`storage_driver` text NOT NULL,
	`storage_key` text NOT NULL,
	`storage_path` text NOT NULL,
	`status` text DEFAULT 'PENDING' NOT NULL,
	`uploaded_by` text NOT NULL,
	`uploaded_at` integer NOT NULL,
	FOREIGN KEY (`uploaded_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `job_locks` (
	`name` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`acquired_at` integer NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `letter_categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `letter_categories_normalized_name_unique` ON `letter_categories` (`normalized_name`);--> statement-breakpoint
CREATE TABLE `letters` (
	`id` text PRIMARY KEY NOT NULL,
	`letter_type` text NOT NULL,
	`letter_number` text NOT NULL,
	`title` text NOT NULL,
	`category_id` text NOT NULL,
	`sender_or_recipient` text NOT NULL,
	`letter_date` text NOT NULL,
	`recorded_at` integer NOT NULL,
	`notes` text,
	`file_asset_id` text NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`category_id`) REFERENCES `letter_categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`file_asset_id`) REFERENCES `file_assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `letters_type_deleted_recorded_idx` ON `letters` (`letter_type`,`deleted_at`,`recorded_at`);--> statement-breakpoint
CREATE INDEX `letters_letter_number_idx` ON `letters` (`letter_number`);--> statement-breakpoint
CREATE INDEX `letters_letter_date_idx` ON `letters` (`letter_date`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`reference_type` text NOT NULL,
	`reference_id` text NOT NULL,
	`is_read` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `notifications_user_read_idx` ON `notifications` (`user_id`,`is_read`);--> statement-breakpoint
CREATE TABLE `other_documents` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`document_type_id` text NOT NULL,
	`notes` text,
	`recorded_at` integer NOT NULL,
	`file_asset_id` text NOT NULL,
	`created_by` text NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`document_type_id`) REFERENCES `document_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`file_asset_id`) REFERENCES `file_assets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `other_documents_type_deleted_recorded_idx` ON `other_documents` (`document_type_id`,`deleted_at`,`recorded_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE TABLE `system_settings` (
	`id` text PRIMARY KEY DEFAULT 'default' NOT NULL,
	`max_upload_size_mb` integer DEFAULT 25 NOT NULL,
	`ai_date_prompt` text DEFAULT 'Baca halaman pertama surat dan temukan tanggal surat (bukan tanggal diterima atau tanggal cap). Kembalikan dalam format DD-MM-YYYY. Jika ada lebih dari satu tanggal, pilih yang berada di dekat nomor surat atau tanda tangan.' NOT NULL,
	`ai_enabled` integer DEFAULT false NOT NULL,
	`auto_backup_enabled` integer DEFAULT true NOT NULL,
	`backup_frequency` text DEFAULT 'DAILY' NOT NULL,
	`backup_time` text DEFAULT '02:00' NOT NULL,
	`gdrive_connected` integer DEFAULT false NOT NULL,
	`gdrive_account_email` text,
	`gdrive_root_folder` text DEFAULT '/e-Arsip' NOT NULL,
	`gdrive_refresh_token_enc` text,
	`gdrive_access_token_enc` text,
	`gdrive_token_expires_at` integer,
	`gdrive_quota_used_bytes` integer,
	`gdrive_quota_total_bytes` integer,
	`gdrive_last_synced_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`full_name` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`job_title` text NOT NULL,
	`role` text NOT NULL,
	`department_id` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);