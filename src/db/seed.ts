import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { createDb, getDb, type Database } from './index';
import {
  DEFAULT_AI_DATE_PROMPT,
  departments,
  documentTypes,
  letterCategories,
  systemSettings,
  users,
} from './schema';
import { normalizeLabel } from '../lib/normalize';
import {
  SEED_DEPARTMENTS,
  SEED_DOCUMENT_TYPES,
  SEED_LETTER_CATEGORIES,
} from './master-data';

const DEFAULT_SEED_PASSWORD = 'Password123!';
const BCRYPT_COST = 10;

function loadEnvIfNeeded(): void {
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }

  const envPath = path.resolve(process.cwd(), '.env');
  if (!existsSync(envPath)) {
    return;
  }

  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }

    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

export async function seedDatabase(database: Database = getDb()): Promise<void> {
  const [adminHash, tuHash, pimpinanHash, bagianHash] = await Promise.all([
    bcrypt.hash(DEFAULT_SEED_PASSWORD, BCRYPT_COST),
    bcrypt.hash(DEFAULT_SEED_PASSWORD, BCRYPT_COST),
    bcrypt.hash(DEFAULT_SEED_PASSWORD, BCRYPT_COST),
    bcrypt.hash(DEFAULT_SEED_PASSWORD, BCRYPT_COST),
  ]);

  await database.transaction(async (tx) => {
    await tx
      .insert(departments)
      .values([...SEED_DEPARTMENTS])
      .onConflictDoNothing({ target: departments.name });

    const [kepegawaianDept] = await tx
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.name, 'Bagian Kepegawaian'))
      .limit(1);

    if (!kepegawaianDept) {
      throw new Error('Failed to resolve seeded department: Bagian Kepegawaian');
    }

    await tx
      .insert(users)
      .values([
        {
          email: 'admin@instansi.go.id',
          fullName: 'Administrator Sistem',
          jobTitle: 'Administrator Sistem',
          role: 'ADMIN',
          departmentId: null,
          passwordHash: adminHash,
          isActive: true,
        },
        {
          email: 'rina.tu@instansi.go.id',
          fullName: 'Rina Setiawati',
          jobTitle: 'Staf Tata Usaha',
          role: 'STAF_TU',
          departmentId: null,
          passwordHash: tuHash,
          isActive: true,
        },
        {
          email: 'pimpinan@instansi.go.id',
          fullName: 'Drs. Ahmad Fauzi',
          jobTitle: 'Kepala Kantor',
          role: 'PIMPINAN',
          departmentId: null,
          passwordHash: pimpinanHash,
          isActive: true,
        },
        {
          email: 'kepegawaian@instansi.go.id',
          fullName: 'Siti Rahma',
          jobTitle: 'Kepala Bagian Kepegawaian',
          role: 'BAGIAN',
          departmentId: kepegawaianDept.id,
          passwordHash: bagianHash,
          isActive: true,
        },
      ])
      .onConflictDoNothing({ target: users.email });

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
        id: 'default',
        maxUploadSizeMb: 25,
        aiEnabled: false,
        aiDatePrompt: DEFAULT_AI_DATE_PROMPT,
        autoBackupEnabled: true,
        backupFrequency: 'DAILY',
        backupTime: '02:00',
        gdriveRootFolder: '/e-Arsip',
      })
      .onConflictDoNothing({ target: systemSettings.id });
  });
}

const isCliEntrypoint = process.argv[1]
  ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  : false;

if (isCliEntrypoint) {
  loadEnvIfNeeded();
  let database: Database | undefined;

  (async () => {
    try {
      database = createDb(process.env.DATABASE_URL ?? '', process.env.DATABASE_AUTH_TOKEN);
      await seedDatabase(database);
      console.log('Database seeded successfully.');
    } finally {
      if (database) {
        database.$client.close();
      }
    }
  })().catch((error: unknown) => {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  });
}
