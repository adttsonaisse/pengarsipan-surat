import { and, desc, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { db } from '@/db';
import {
  backupJobs,
  fileAssets,
  letterCategories,
  letters,
  otherDocuments,
  type BackupStatus,
  type BackupTrigger,
  type LetterType,
} from '@/db/schema';
import { jakartaDayRangeUtc, toJakartaDateString } from '@/lib/time/jakarta';
import type { SessionUser } from '@/lib/auth/session';
import {
  listRecentActionableDispositions,
  type ActionableDispositionItem,
} from '@/lib/dispositions/service';

export type IndonesianGreeting =
  | 'Selamat pagi'
  | 'Selamat siang'
  | 'Selamat sore'
  | 'Selamat malam';

export type LetterSummary = {
  id: string;
  letterType: LetterType;
  letterNumber: string;
  title: string;
  categoryId: string;
  categoryName: string;
  senderOrRecipient: string;
  letterDate: string;
  recordedAt: string;
  fileAsset: {
    id: string;
    originalFilename: string;
    mimeType: string;
    originalSizeBytes: number;
    storedSizeBytes: number;
    isCompressed: boolean;
  };
};

export type LatestBackupSummary = {
  id: string;
  triggerType: BackupTrigger;
  status: BackupStatus;
  totalFiles: number;
  totalSizeBytes: number;
  errorMessage: string | null;
  startedAt: string;
  finishedAt: string | null;
};

export type DashboardSummary = {
  kpis: {
    totalLetters: number;
    lettersThisMonth: number;
    totalOtherDocuments: number;
  };
  latestMasuk: LetterSummary | null;
  latestKeluar: LetterSummary | null;
  recentLetters: LetterSummary[];
  actionableDispositions: {
    totalActionable: number;
    items: ActionableDispositionItem[];
  };
  latestBackup: LatestBackupSummary | null;
};

const HONORIFIC_PREFIXES = new Set([
  'drs.',
  'dr.',
  'ir.',
  'h.',
  'hj.',
  'prof.',
]);

/**
 * Maps a 0–23 hour value to the appropriate Indonesian time-of-day greeting (`FR-003`).
 */
export function getIndonesianGreeting(hour: number): IndonesianGreeting {
  const normalized = Number.isFinite(hour)
    ? ((Math.trunc(hour) % 24) + 24) % 24
    : 9;

  if (normalized >= 4 && normalized <= 10) {
    return 'Selamat pagi';
  }
  if (normalized >= 11 && normalized <= 14) {
    return 'Selamat siang';
  }
  if (normalized >= 15 && normalized <= 17) {
    return 'Selamat sore';
  }
  return 'Selamat malam';
}

/**
 * Returns the current hour (`0..23`) in `Asia/Jakarta`.
 */
export function getJakartaHour(date: Date = new Date()): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
  const parsed = Number(formatted);
  return Number.isFinite(parsed) ? parsed % 24 : 9;
}

/**
 * Formats a date in Indonesian long format (`Senin, 18 Desember 2026`) in `Asia/Jakarta`.
 */
export function formatIndonesianFullDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);
}

/**
 * Extracts a person's display first name, skipping common Indonesian honorific prefixes.
 */
export function extractFirstName(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const nonPrefix = words.find(
    (word) => !HONORIFIC_PREFIXES.has(word.toLowerCase())
  );
  return nonPrefix ?? words[0] ?? 'Pengguna';
}

/**
 * Computes UTC `Date` boundaries `[monthStart, nextMonthStart)` for the current calendar month in `APP_TIMEZONE` (default `Asia/Jakarta`).
 */
export function getJakartaMonthBounds(now: Date = new Date()): {
  monthStart: Date;
  nextMonthStart: Date;
} {
  const [yearStr, monthStr] = toJakartaDateString(now).split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const pad = (n: number, w: number) => String(n).padStart(w, '0');
  const monthStart = jakartaDayRangeUtc(`${pad(year, 4)}-${pad(month, 2)}-01`).start;
  const nextMonthStart = jakartaDayRangeUtc(
    `${pad(nextYear, 4)}-${pad(nextMonth, 2)}-01`
  ).start;

  return { monthStart, nextMonthStart };
}

type JoinedLetterSummaryRow = {
  id: string;
  letterType: LetterType;
  letterNumber: string;
  title: string;
  categoryId: string;
  categoryName: string;
  senderOrRecipient: string;
  letterDate: string;
  recordedAt: Date | string;
  fileAssetId: string;
  originalFilename: string;
  mimeType: string;
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
};

const letterSummarySelection = {
  id: letters.id,
  letterType: letters.letterType,
  letterNumber: letters.letterNumber,
  title: letters.title,
  categoryId: letters.categoryId,
  categoryName: letterCategories.name,
  senderOrRecipient: letters.senderOrRecipient,
  letterDate: letters.letterDate,
  recordedAt: letters.recordedAt,
  fileAssetId: fileAssets.id,
  originalFilename: fileAssets.originalFilename,
  mimeType: fileAssets.mimeType,
  originalSizeBytes: fileAssets.originalSizeBytes,
  storedSizeBytes: fileAssets.storedSizeBytes,
  isCompressed: fileAssets.isCompressed,
};

function toIsoString(value: Date | string): string {
  return value instanceof Date
    ? value.toISOString()
    : new Date(value).toISOString();
}

function mapLetterSummary(row: JoinedLetterSummaryRow): LetterSummary {
  return {
    id: row.id,
    letterType: row.letterType,
    letterNumber: row.letterNumber,
    title: row.title,
    categoryId: row.categoryId,
    categoryName: row.categoryName,
    senderOrRecipient: row.senderOrRecipient,
    letterDate: row.letterDate,
    recordedAt: toIsoString(row.recordedAt),
    fileAsset: {
      id: row.fileAssetId,
      originalFilename: row.originalFilename,
      mimeType: row.mimeType,
      originalSizeBytes: row.originalSizeBytes,
      storedSizeBytes: row.storedSizeBytes,
      isCompressed: row.isCompressed,
    },
  };
}

/**
 * Loads Dashboard KPIs, latest Surat Masuk / Surat Keluar, top 5 recent letters,
 * RBAC-scoped actionable dispositions, and latest backup job status (`FR-003`, `FR-004`).
 */
export async function getDashboardSummary(
  userOrNow?: SessionUser | Date,
  maybeNow?: Date
): Promise<DashboardSummary> {
  const user = userOrNow instanceof Date ? undefined : userOrNow;
  const now = userOrNow instanceof Date ? userOrNow : (maybeNow ?? new Date());
  const { monthStart, nextMonthStart } = getJakartaMonthBounds(now);

  const [
    totalLettersRows,
    monthLettersRows,
    totalOtherDocsRows,
    latestMasukRows,
    latestKeluarRows,
    recentLetterRows,
    latestBackupRows,
    actionableDispositions,
  ] = await Promise.all([
    db
      .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
      .from(letters)
      .where(isNull(letters.deletedAt)),
    db
      .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
      .from(letters)
      .where(
        and(
          isNull(letters.deletedAt),
          gte(letters.recordedAt, monthStart),
          lt(letters.recordedAt, nextMonthStart)
        )
      ),
    db
      .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
      .from(otherDocuments)
      .where(isNull(otherDocuments.deletedAt)),
    db
      .select(letterSummarySelection)
      .from(letters)
      .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
      .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
      .where(and(isNull(letters.deletedAt), eq(letters.letterType, 'MASUK')))
      .orderBy(desc(letters.recordedAt), desc(letters.id))
      .limit(1),
    db
      .select(letterSummarySelection)
      .from(letters)
      .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
      .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
      .where(and(isNull(letters.deletedAt), eq(letters.letterType, 'KELUAR')))
      .orderBy(desc(letters.recordedAt), desc(letters.id))
      .limit(1),
    db
      .select(letterSummarySelection)
      .from(letters)
      .innerJoin(letterCategories, eq(letters.categoryId, letterCategories.id))
      .innerJoin(fileAssets, eq(letters.fileAssetId, fileAssets.id))
      .where(isNull(letters.deletedAt))
      .orderBy(desc(letters.recordedAt), desc(letters.id))
      .limit(5),
    db
      .select({
        id: backupJobs.id,
        triggerType: backupJobs.triggerType,
        status: backupJobs.status,
        totalFiles: backupJobs.totalFiles,
        totalSizeBytes: backupJobs.totalSizeBytes,
        errorMessage: backupJobs.errorMessage,
        startedAt: backupJobs.startedAt,
        finishedAt: backupJobs.finishedAt,
      })
      .from(backupJobs)
      .orderBy(desc(backupJobs.startedAt), desc(backupJobs.id))
      .limit(1),
    user
      ? listRecentActionableDispositions(user, 2)
      : Promise.resolve({ totalActionable: 0, items: [] }),
  ]);

  const latestBackupRow = latestBackupRows[0];

  return {
    kpis: {
      totalLetters: Number(totalLettersRows[0]?.count ?? 0),
      lettersThisMonth: Number(monthLettersRows[0]?.count ?? 0),
      totalOtherDocuments: Number(totalOtherDocsRows[0]?.count ?? 0),
    },
    latestMasuk: latestMasukRows[0]
      ? mapLetterSummary(latestMasukRows[0])
      : null,
    latestKeluar: latestKeluarRows[0]
      ? mapLetterSummary(latestKeluarRows[0])
      : null,
    recentLetters: recentLetterRows.map(mapLetterSummary),
    actionableDispositions,
    latestBackup: latestBackupRow
      ? {
          id: latestBackupRow.id,
          triggerType: latestBackupRow.triggerType,
          status: latestBackupRow.status,
          totalFiles: Number(latestBackupRow.totalFiles ?? 0),
          totalSizeBytes: Number(latestBackupRow.totalSizeBytes ?? 0),
          errorMessage: latestBackupRow.errorMessage ?? null,
          startedAt: toIsoString(latestBackupRow.startedAt),
          finishedAt: latestBackupRow.finishedAt
            ? toIsoString(latestBackupRow.finishedAt)
            : null,
        }
      : null,
  };
}
