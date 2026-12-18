import ExcelJS from 'exceljs';
import type { LetterType } from '@/db/schema';
import {
  formatDispositionStatusLabel,
  type LetterListItem,
} from './letters';

export type LetterExportRow = {
  letterNumber: string;
  letterType: LetterType;
  title: string;
  categoryName: string;
  senderOrRecipient: string;
  letterDate: string;
  recordedAt: string;
  dispositionStatus: string;
  notes: string | null;
  fileFormat: string;
};

const EXCEL_COLUMNS: Array<{
  header: string;
  key: keyof LetterExportRow;
  width: number;
}> = [
  { header: 'Nomor Surat', key: 'letterNumber', width: 24 },
  { header: 'Jenis Surat', key: 'letterType', width: 16 },
  { header: 'Judul / Perihal', key: 'title', width: 42 },
  { header: 'Kategori', key: 'categoryName', width: 20 },
  { header: 'Pengirim/Tujuan', key: 'senderOrRecipient', width: 28 },
  { header: 'Tanggal Surat', key: 'letterDate', width: 16 },
  { header: 'Tanggal Rekam', key: 'recordedAt', width: 20 },
  { header: 'Status Disposisi', key: 'dispositionStatus', width: 20 },
  { header: 'Keterangan', key: 'notes', width: 32 },
  { header: 'Format File', key: 'fileFormat', width: 14 },
];

function formatFileFormatLabel(mimeType: string): string {
  if (mimeType === 'application/pdf') {
    return 'PDF';
  }
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return 'JPG';
  }
  const subtype = mimeType.split('/')[1]?.trim();
  return subtype ? subtype.toUpperCase() : 'FILE';
}

/**
 * Formats an ISO timestamp or Date in `Asia/Jakarta` (`YYYY-MM-DD HH:mm`) for Excel export cells.
 */
export function formatRecordedAtForExport(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '00';
  const hour = get('hour') === '24' ? '00' : get('hour');
  return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}`;
}

/**
 * Returns `YYYYMMDD` in `Asia/Jakarta` timezone for export filenames.
 */
export function getExportDateStamp(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}`;
}

/**
 * Converts `listLettersForExport` items into formatted Excel export row objects.
 */
export function mapLetterItemsToExportRows(
  items: LetterListItem[]
): LetterExportRow[] {
  return items.map((item) => ({
    letterNumber: item.letterNumber,
    letterType: item.letterType,
    title: item.title,
    categoryName: item.categoryName,
    senderOrRecipient: item.senderOrRecipient,
    letterDate: item.letterDate,
    recordedAt: formatRecordedAtForExport(item.recordedAt),
    dispositionStatus: formatDispositionStatusLabel(item.dispositionStatus),
    notes: item.notes,
    fileFormat: formatFileFormatLabel(item.fileAsset.mimeType),
  }));
}

/**
 * Builds an `.xlsx` workbook buffer with worksheet `'Arsip Surat'` and the 10 PRD FR-010 columns.
 */
export async function buildLettersExcelBuffer(
  rows: LetterExportRow[]
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'e-Arsip';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('Arsip Surat', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = EXCEL_COLUMNS;

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFEEF2FF' },
  };
  headerRow.alignment = { vertical: 'middle' };

  for (const row of rows) {
    sheet.addRow({
      letterNumber: row.letterNumber,
      letterType: row.letterType === 'MASUK' ? 'Surat Masuk' : 'Surat Keluar',
      title: row.title,
      categoryName: row.categoryName,
      senderOrRecipient: row.senderOrRecipient,
      letterDate: row.letterDate,
      recordedAt: row.recordedAt,
      dispositionStatus: row.dispositionStatus,
      notes: row.notes && row.notes.trim().length > 0 ? row.notes : '-',
      fileFormat: row.fileFormat,
    });
  }

  const output = await workbook.xlsx.writeBuffer();
  return Buffer.from(output);
}
