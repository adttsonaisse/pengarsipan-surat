// Idempotent production bootstrap: master data, default system settings and ONE admin
// account (from BOOTSTRAP_ADMIN_* env). Never creates demo users. Safe to re-run.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createDb, type Database } from './index';
import {
  SEED_DEPARTMENTS,
  SEED_DOCUMENT_TYPES,
  SEED_LETTER_CATEGORIES,
} from './master-data';
import {
  DEFAULT_AI_DATE_PROMPT,
  departments,
  documentTypes,
  letterCategories,
  systemSettings,
  users,
} from './schema';
import {
  BOOTSTRAP_BCRYPT_COST,
  parseBootstrapEnv,
  type BootstrapAdminConfig,
} from '../lib/bootstrap-config';
import { normalizeLabel } from '../lib/normalize';
import {
  DEFAULT_AUTO_BACKUP_ENABLED,
  DEFAULT_BACKUP_FREQUENCY,
  DEFAULT_BACKUP_TIME,
  DEFAULT_GDRIVE_ROOT_FOLDER,
  DEFAULT_MAX_UPLOAD_SIZE_MB,
  DEFAULT_SETTINGS_ID,
} from '../lib/settings/defaults';

export async function bootstrapDatabase(
  database: Database,
  admin: BootstrapAdminConfig
): Promise<{ adminCreated: boolean }> {
  const passwordHash = await bcrypt.hash(admin.password, BOOTSTRAP_BCRYPT_COST);

  return database.transaction(async (tx) => {
    // No conflict target: a department renamed only by case must also count as existing.
    await tx
      .insert(departments)
      .values([...SEED_DEPARTMENTS])
      .onConflictDoNothing();
    await tx
      .insert(letterCategories)
      .values(
        SEED_LETTER_CATEGORIES.map((name) => ({
          name,
          normalizedName: normalizeLabel(name),
        }))
      )
      .onConflictDoNothing({ target: letterCategories.normalizedName });
    await tx
      .insert(documentTypes)
      .values(
        SEED_DOCUMENT_TYPES.map((item) => ({
          name: item.name,
          normalizedName: normalizeLabel(item.name),
          badgeColor: item.badgeColor,
        }))
      )
      .onConflictDoNothing({ target: documentTypes.normalizedName });
    await tx
      .insert(systemSettings)
      .values({
        id: DEFAULT_SETTINGS_ID,
        maxUploadSizeMb: DEFAULT_MAX_UPLOAD_SIZE_MB,
        aiEnabled: false,
        aiDatePrompt: DEFAULT_AI_DATE_PROMPT,
        autoBackupEnabled: DEFAULT_AUTO_BACKUP_ENABLED,
        backupFrequency: DEFAULT_BACKUP_FREQUENCY,
        backupTime: DEFAULT_BACKUP_TIME,
        gdriveRootFolder: DEFAULT_GDRIVE_ROOT_FOLDER,
      })
      .onConflictDoNothing({ target: systemSettings.id });

    // Existing account with this email is left untouched (password not overwritten).
    const inserted = await tx
      .insert(users)
      .values({
        email: admin.email,
        fullName: admin.fullName,
        jobTitle: 'Administrator Sistem',
        role: 'ADMIN',
        departmentId: null,
        passwordHash,
        isActive: true,
      })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });

    if (inserted.length === 0) {
      const [existing] = await tx
        .select({ role: users.role })
        .from(users)
        .where(eq(users.email, admin.email))
        .limit(1);
      if (existing?.role !== 'ADMIN') {
        // Throwing rolls back the whole bootstrap, so nothing is half-provisioned.
        throw new Error(
          `BOOTSTRAP_ADMIN_EMAIL ${admin.email} already belongs to a ${existing?.role ?? 'unknown'} account, so no admin was created. ` +
            'Use a different email, or change that account to ADMIN first.'
        );
      }
    }

    return { adminCreated: inserted.length > 0 };
  });
}

async function main(): Promise<void> {
  const admin = parseBootstrapEnv(process.env);
  const database = createDb(process.env.DATABASE_URL ?? '', process.env.DATABASE_AUTH_TOKEN);
  try {
    const { adminCreated } = await bootstrapDatabase(database, admin);
    console.log(
      adminCreated
        ? `[bootstrap] master data ensured; admin ${admin.email} created`
        : `[bootstrap] master data ensured; admin ${admin.email} already exists (unchanged)`
    );
  } finally {
    database.$client.close();
  }
}

const isCliEntrypoint = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isCliEntrypoint) {
  main().catch((error: unknown) => {
    console.error('[bootstrap] failed:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
