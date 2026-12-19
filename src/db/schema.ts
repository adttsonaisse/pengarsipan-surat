import { sql } from "drizzle-orm";
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const DEFAULT_AI_DATE_PROMPT =
  "Baca halaman pertama surat dan temukan tanggal surat (bukan tanggal diterima atau tanggal cap). Kembalikan dalam format DD-MM-YYYY. Jika ada lebih dari satu tanggal, pilih yang berada di dekat nomor surat atau tanda tangan.";

export const userRoleEnum = {
  enumValues: ["ADMIN", "STAF_TU", "PIMPINAN", "BAGIAN"] as const,
};

export const letterTypeEnum = {
  enumValues: ["MASUK", "KELUAR"] as const,
};

export const storageDriverEnum = {
  enumValues: ["LOCAL", "GDRIVE"] as const,
};

export const fileAssetStatusEnum = {
  enumValues: ["PENDING", "ATTACHED", "ORPHANED"] as const,
};

export const dispositionStatusEnum = {
  enumValues: ["BELUM_DIBACA", "DIPROSES", "SELESAI"] as const,
};

export const notificationTypeEnum = {
  enumValues: [
    "DISPOSITION_NEW",
    "DISPOSITION_UPDATED",
    "BACKUP_FAILED",
  ] as const,
};

export const backupTriggerEnum = {
  enumValues: ["OTOMATIS", "MANUAL", "PRE_RESTORE"] as const,
};

export const backupStatusEnum = {
  enumValues: ["BERJALAN", "BERHASIL", "GAGAL"] as const,
};

export const backupFrequencyEnum = {
  enumValues: ["DAILY", "WEEKLY", "MONTHLY"] as const,
};

export type UserRole = (typeof userRoleEnum.enumValues)[number];
export type LetterType = (typeof letterTypeEnum.enumValues)[number];
export type StorageDriver = (typeof storageDriverEnum.enumValues)[number];
export type FileAssetStatus = (typeof fileAssetStatusEnum.enumValues)[number];
export type DispositionStatus =
  (typeof dispositionStatusEnum.enumValues)[number];
export type NotificationType = (typeof notificationTypeEnum.enumValues)[number];
export type BackupTrigger = (typeof backupTriggerEnum.enumValues)[number];
export type BackupStatus = (typeof backupStatusEnum.enumValues)[number];
export type BackupFrequency = (typeof backupFrequencyEnum.enumValues)[number];

export const departments = sqliteTable(
  "departments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    name: text("name").notNull().unique(),
    picName: text("pic_name").notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    // Names that differ only by case are the same department (AdminConflictError -> 409).
    uniqueIndex("departments_name_lower_unique").on(sql`lower(${table.name})`),
  ],
);

export const users = sqliteTable("users", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  fullName: text("full_name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  jobTitle: text("job_title").notNull(),
  role: text("role", { enum: userRoleEnum.enumValues }).notNull(),
  departmentId: text("department_id").references(() => departments.id),
  isActive: integer("is_active", { mode: "boolean" }).default(true).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const fileAssets = sqliteTable("file_assets", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  originalFilename: text("original_filename").notNull(),
  mimeType: text("mime_type").notNull(),
  originalSizeBytes: integer("original_size_bytes").notNull(),
  storedSizeBytes: integer("stored_size_bytes").notNull(),
  isCompressed: integer("is_compressed", { mode: "boolean" })
    .default(false)
    .notNull(),
  storageDriver: text("storage_driver", {
    enum: storageDriverEnum.enumValues,
  }).notNull(),
  storageKey: text("storage_key").notNull(),
  storagePath: text("storage_path").notNull(),
  status: text("status", { enum: fileAssetStatusEnum.enumValues })
    .default("PENDING")
    .notNull(),
  uploadedBy: text("uploaded_by")
    .notNull()
    .references(() => users.id),
  uploadedAt: integer("uploaded_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const letterCategories = sqliteTable("letter_categories", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const letters = sqliteTable(
  "letters",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    letterType: text("letter_type", {
      enum: letterTypeEnum.enumValues,
    }).notNull(),
    letterNumber: text("letter_number").notNull(),
    title: text("title").notNull(),
    categoryId: text("category_id")
      .notNull()
      .references(() => letterCategories.id),
    senderOrRecipient: text("sender_or_recipient").notNull(),
    letterDate: text("letter_date").notNull(),
    recordedAt: integer("recorded_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
    notes: text("notes"),
    fileAssetId: text("file_asset_id")
      .notNull()
      .references(() => fileAssets.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("letters_type_deleted_recorded_idx").on(
      table.letterType,
      table.deletedAt,
      table.recordedAt,
    ),
    index("letters_letter_number_idx").on(table.letterNumber),
    index("letters_letter_date_idx").on(table.letterDate),
  ],
);

export const documentTypes = sqliteTable("document_types", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull().unique(),
  badgeColor: text("badge_color").notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const otherDocuments = sqliteTable(
  "other_documents",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    title: text("title").notNull(),
    documentTypeId: text("document_type_id")
      .notNull()
      .references(() => documentTypes.id),
    notes: text("notes"),
    recordedAt: integer("recorded_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
    fileAssetId: text("file_asset_id")
      .notNull()
      .references(() => fileAssets.id),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
  },
  (table) => [
    index("other_documents_type_deleted_recorded_idx").on(
      table.documentTypeId,
      table.deletedAt,
      table.recordedAt,
    ),
  ],
);

export const dispositions = sqliteTable("dispositions", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  letterId: text("letter_id")
    .notNull()
    .references(() => letters.id),
  senderUserId: text("sender_user_id")
    .notNull()
    .references(() => users.id),
  instruction: text("instruction").notNull(),
  dueDate: text("due_date"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const dispositionRecipients = sqliteTable(
  "disposition_recipients",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    dispositionId: text("disposition_id")
      .notNull()
      .references(() => dispositions.id, { onDelete: "cascade" }),
    departmentId: text("department_id")
      .notNull()
      .references(() => departments.id),
    status: text("status", { enum: dispositionStatusEnum.enumValues })
      .default("BELUM_DIBACA")
      .notNull(),
    followUpNote: text("follow_up_note"),
    version: integer("version").default(1).notNull(),
    readAt: integer("read_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    updatedBy: text("updated_by").references(() => users.id),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index("disposition_recipients_dept_status_idx").on(
      table.departmentId,
      table.status,
    ),
  ],
);

export const notifications = sqliteTable(
  "notifications",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    type: text("type", { enum: notificationTypeEnum.enumValues }).notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    referenceType: text("reference_type").notNull(),
    referenceId: text("reference_id").notNull(),
    isRead: integer("is_read", { mode: "boolean" }).default(false).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (table) => [
    index("notifications_user_read_idx").on(table.userId, table.isRead),
  ],
);

export const backupJobs = sqliteTable("backup_jobs", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  triggerType: text("trigger_type", {
    enum: backupTriggerEnum.enumValues,
  }).notNull(),
  status: text("status", { enum: backupStatusEnum.enumValues }).notNull(),
  totalFiles: integer("total_files").default(0).notNull(),
  totalSizeBytes: integer("total_size_bytes").default(0).notNull(),
  storageKey: text("storage_key"),
  errorMessage: text("error_message"),
  createdBy: text("created_by").references(() => users.id),
  startedAt: integer("started_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
  finishedAt: integer("finished_at", { mode: "timestamp_ms" }),
});

export const systemSettings = sqliteTable("system_settings", {
  id: text("id").default("default").primaryKey(),
  maxUploadSizeMb: integer("max_upload_size_mb").default(25).notNull(),
  aiDatePrompt: text("ai_date_prompt")
    .default(DEFAULT_AI_DATE_PROMPT)
    .notNull(),
  aiEnabled: integer("ai_enabled", { mode: "boolean" })
    .default(false)
    .notNull(),
  autoBackupEnabled: integer("auto_backup_enabled", { mode: "boolean" })
    .default(true)
    .notNull(),
  backupFrequency: text("backup_frequency", {
    enum: backupFrequencyEnum.enumValues,
  })
    .default("DAILY")
    .notNull(),
  backupTime: text("backup_time").default("02:00").notNull(),
  gdriveConnected: integer("gdrive_connected", { mode: "boolean" })
    .default(false)
    .notNull(),
  gdriveAccountEmail: text("gdrive_account_email"),
  gdriveRootFolder: text("gdrive_root_folder").default("/e-Arsip").notNull(),
  gdriveRefreshTokenEnc: text("gdrive_refresh_token_enc"),
  gdriveAccessTokenEnc: text("gdrive_access_token_enc"),
  gdriveTokenExpiresAt: integer("gdrive_token_expires_at", {
    mode: "timestamp_ms",
  }),
  gdriveQuotaUsedBytes: integer("gdrive_quota_used_bytes"),
  gdriveQuotaTotalBytes: integer("gdrive_quota_total_bytes"),
  gdriveLastSyncedAt: integer("gdrive_last_synced_at", {
    mode: "timestamp_ms",
  }),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const auditLogs = sqliteTable("audit_logs", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  actorUserId: text("actor_user_id").references(() => users.id),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  metadata: text("metadata", { mode: "json" })
    .$type<Record<string, unknown>>()
    .$defaultFn(() => ({})),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .$defaultFn(() => new Date())
    .notNull(),
});

export const jobLocks = sqliteTable("job_locks", {
  name: text("name").primaryKey(),
  token: text("token").notNull(),
  acquiredAt: integer("acquired_at", { mode: "timestamp_ms" }).notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
});
