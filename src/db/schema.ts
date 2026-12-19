import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

export const DEFAULT_AI_DATE_PROMPT =
  'Baca halaman pertama surat dan temukan tanggal surat (bukan tanggal diterima atau tanggal cap). Kembalikan dalam format DD-MM-YYYY. Jika ada lebih dari satu tanggal, pilih yang berada di dekat nomor surat atau tanda tangan.';

export const userRoleEnum = pgEnum('user_role', [
  'ADMIN',
  'STAF_TU',
  'PIMPINAN',
  'BAGIAN',
]);

export const letterTypeEnum = pgEnum('letter_type', ['MASUK', 'KELUAR']);

export const storageDriverEnum = pgEnum('storage_driver', ['LOCAL', 'GDRIVE']);

export const fileAssetStatusEnum = pgEnum('file_asset_status', [
  'PENDING',
  'ATTACHED',
  'ORPHANED',
]);

export const dispositionStatusEnum = pgEnum('disposition_status', [
  'BELUM_DIBACA',
  'DIPROSES',
  'SELESAI',
]);

export const notificationTypeEnum = pgEnum('notification_type', [
  'DISPOSITION_NEW',
  'DISPOSITION_UPDATED',
  'BACKUP_FAILED',
]);

export const backupTriggerEnum = pgEnum('backup_trigger', [
  'OTOMATIS',
  'MANUAL',
  'PRE_RESTORE',
]);

export const backupStatusEnum = pgEnum('backup_status', [
  'BERJALAN',
  'BERHASIL',
  'GAGAL',
]);

export const backupFrequencyEnum = pgEnum('backup_frequency', [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
]);

export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type LetterType = (typeof letterTypeEnum.enumValues)[number];
export type StorageDriver = (typeof storageDriverEnum.enumValues)[number];
export type FileAssetStatus = (typeof fileAssetStatusEnum.enumValues)[number];
export type DispositionStatus = (typeof dispositionStatusEnum.enumValues)[number];
export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type BackupTrigger = (typeof backupTriggerEnum.enumValues)[number];
export type BackupStatus = (typeof backupStatusEnum.enumValues)[number];
export type BackupFrequency = (typeof backupFrequencyEnum.enumValues)[number];

export const departments = pgTable('departments', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull().unique(),
  picName: text('pic_name').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  jobTitle: text('job_title').notNull(),
  role: userRoleEnum('role').notNull(),
  departmentId: uuid('department_id').references(() => departments.id),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  userId: uuid('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const fileAssets = pgTable('file_assets', {
  id: uuid('id').defaultRandom().primaryKey(),
  originalFilename: text('original_filename').notNull(),
  mimeType: text('mime_type').notNull(),
  originalSizeBytes: integer('original_size_bytes').notNull(),
  storedSizeBytes: integer('stored_size_bytes').notNull(),
  isCompressed: boolean('is_compressed').default(false).notNull(),
  storageDriver: storageDriverEnum('storage_driver').notNull(),
  storageKey: text('storage_key').notNull(),
  storagePath: text('storage_path').notNull(),
  status: fileAssetStatusEnum('status').default('PENDING').notNull(),
  uploadedBy: uuid('uploaded_by')
    .notNull()
    .references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).defaultNow().notNull(),
});

export const letterCategories = pgTable('letter_categories', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  normalizedName: text('normalized_name').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const letters = pgTable(
  'letters',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    letterType: letterTypeEnum('letter_type').notNull(),
    letterNumber: text('letter_number').notNull(),
    title: text('title').notNull(),
    categoryId: uuid('category_id')
      .notNull()
      .references(() => letterCategories.id),
    senderOrRecipient: text('sender_or_recipient').notNull(),
    letterDate: date('letter_date').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    notes: text('notes'),
    fileAssetId: uuid('file_asset_id')
      .notNull()
      .references(() => fileAssets.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('letters_type_deleted_recorded_idx').on(
      table.letterType,
      table.deletedAt,
      table.recordedAt
    ),
    index('letters_letter_number_idx').on(table.letterNumber),
    index('letters_letter_date_idx').on(table.letterDate),
  ]
);

export const documentTypes = pgTable('document_types', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  normalizedName: text('normalized_name').notNull().unique(),
  badgeColor: text('badge_color').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const otherDocuments = pgTable(
  'other_documents',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    title: text('title').notNull(),
    documentTypeId: uuid('document_type_id')
      .notNull()
      .references(() => documentTypes.id),
    notes: text('notes'),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    fileAssetId: uuid('file_asset_id')
      .notNull()
      .references(() => fileAssets.id),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [
    index('other_documents_type_deleted_recorded_idx').on(
      table.documentTypeId,
      table.deletedAt,
      table.recordedAt
    ),
  ]
);

export const dispositions = pgTable('dispositions', {
  id: uuid('id').defaultRandom().primaryKey(),
  letterId: uuid('letter_id')
    .notNull()
    .references(() => letters.id),
  senderUserId: uuid('sender_user_id')
    .notNull()
    .references(() => users.id),
  instruction: varchar('instruction', { length: 200 }).notNull(),
  dueDate: date('due_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export const dispositionRecipients = pgTable(
  'disposition_recipients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    dispositionId: uuid('disposition_id')
      .notNull()
      .references(() => dispositions.id, { onDelete: 'cascade' }),
    departmentId: uuid('department_id')
      .notNull()
      .references(() => departments.id),
    status: dispositionStatusEnum('status').default('BELUM_DIBACA').notNull(),
    followUpNote: text('follow_up_note'),
    version: integer('version').default(1).notNull(),
    readAt: timestamp('read_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('disposition_recipients_dept_status_idx').on(
      table.departmentId,
      table.status
    ),
  ]
);

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    type: notificationTypeEnum('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    referenceType: text('reference_type').notNull(),
    referenceId: uuid('reference_id').notNull(),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('notifications_user_read_idx').on(table.userId, table.isRead)]
);

export const backupJobs = pgTable('backup_jobs', {
  id: uuid('id').defaultRandom().primaryKey(),
  triggerType: backupTriggerEnum('trigger_type').notNull(),
  status: backupStatusEnum('status').notNull(),
  totalFiles: integer('total_files').default(0).notNull(),
  totalSizeBytes: bigint('total_size_bytes', { mode: 'number' }).default(0).notNull(),
  storageKey: text('storage_key'),
  errorMessage: text('error_message'),
  createdBy: uuid('created_by').references(() => users.id),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
});

export const systemSettings = pgTable('system_settings', {
  id: text('id').default('default').primaryKey(),
  maxUploadSizeMb: integer('max_upload_size_mb').default(25).notNull(),
  aiDatePrompt: text('ai_date_prompt').default(DEFAULT_AI_DATE_PROMPT).notNull(),
  aiEnabled: boolean('ai_enabled').default(false).notNull(),
  autoBackupEnabled: boolean('auto_backup_enabled').default(true).notNull(),
  backupFrequency: backupFrequencyEnum('backup_frequency').default('DAILY').notNull(),
  backupTime: text('backup_time').default('02:00').notNull(),
  gdriveConnected: boolean('gdrive_connected').default(false).notNull(),
  gdriveAccountEmail: text('gdrive_account_email'),
  gdriveRootFolder: text('gdrive_root_folder').default('/e-Arsip').notNull(),
  gdriveRefreshTokenEnc: text('gdrive_refresh_token_enc'),
  gdriveAccessTokenEnc: text('gdrive_access_token_enc'),
  gdriveTokenExpiresAt: timestamp('gdrive_token_expires_at', { withTimezone: true }),
  gdriveQuotaUsedBytes: bigint('gdrive_quota_used_bytes', { mode: 'number' }),
  gdriveQuotaTotalBytes: bigint('gdrive_quota_total_bytes', { mode: 'number' }),
  gdriveLastSyncedAt: timestamp('gdrive_last_synced_at', { withTimezone: true }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: uuid('id').defaultRandom().primaryKey(),
  actorUserId: uuid('actor_user_id').references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  metadata: jsonb('metadata').$type<Record<string, unknown>>().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});
