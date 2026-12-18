import type { AggregatedDispositionStatus } from '@/lib/archive/letters';

export const LETTER_PAGE_SIZE = 7;

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

/**
 * Formats byte sizes in Indonesian locale (`B`, `KB`, or 1-decimal `MB`).
 */
export function formatSizeId(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '0 B';
  }
  if (bytes < BYTES_PER_KB) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < BYTES_PER_MB) {
    return `${Math.round(bytes / BYTES_PER_KB)} KB`;
  }
  const mb = bytes / BYTES_PER_MB;
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(mb);
  return `${formatted} MB`;
}

/**
 * Formats a file's compression ratio (`X,X MB → Y,Y MB`) when PDF compression reduced size.
 */
export function formatFileRatio(file: {
  originalSizeBytes: number;
  storedSizeBytes: number;
  isCompressed: boolean;
}): { text: string; compressed: boolean } {
  const compressed =
    file.isCompressed &&
    file.storedSizeBytes > 0 &&
    file.storedSizeBytes < file.originalSizeBytes;

  if (compressed) {
    return {
      text: `${formatSizeId(file.originalSizeBytes)} → ${formatSizeId(file.storedSizeBytes)}`,
      compressed: true,
    };
  }

  return {
    text: formatSizeId(file.storedSizeBytes || file.originalSizeBytes),
    compressed: false,
  };
}

/**
 * Resolves display badge label (`PDF` or `JPG`) for an archive file asset.
 */
export function getFileFormatLabel(
  mimeType: string,
  filename: string
): 'PDF' | 'JPG' {
  const mime = mimeType.toLowerCase();
  const lowerName = filename.toLowerCase();
  if (mime.includes('pdf') || lowerName.endsWith('.pdf')) {
    return 'PDF';
  }
  return 'JPG';
}

/**
 * Formats an ISO `YYYY-MM-DD` date string into `DD MMM YYYY` without timezone shifts.
 */
export function formatLetterDateId(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
    return isoDate;
  }
  const [year, month, day] = parts;
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

/**
 * Formats a server timestamp in `Asia/Jakarta` as `DD MMM YYYY · HH.mm`.
 */
export function formatRecordedAtId(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  const datePart = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(date);

  const timePart = new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  })
    .format(date)
    .replace(':', '.');

  return `${datePart} · ${timePart}`;
}

/**
 * Formats a timestamp as concise Indonesian relative time (`Baru saja`, `X menit lalu`, `Kemarin`)
 * falling back to formatted date/time for items older than 7 days.
 */
export function formatRelativeTimeId(
  value: string | Date,
  now: Date = new Date()
): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  const diffMs = now.getTime() - date.getTime();
  if (diffMs < 60_000) {
    return 'Baru saja';
  }

  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return `${diffMinutes} menit lalu`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} jam lalu`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) {
    return 'Kemarin';
  }
  if (diffDays < 7) {
    return `${diffDays} hari lalu`;
  }

  return formatRecordedAtId(date);
}

/**
 * Returns today's calendar date (`YYYY-MM-DD`) in `Asia/Jakarta`.
 */
export function getTodayJakartaIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
}

/**
 * Returns Indonesian label and badge styling tokens for aggregated disposition statuses.
 */
export function getDispositionBadgeMeta(status: AggregatedDispositionStatus): {
  label: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'BELUM_DIDISPOSISI':
      return {
        label: 'Belum didisposisi',
        badgeClass: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]',
        dotClass: 'bg-[#94a3b8]',
      };
    case 'BELUM_DIBACA':
      return {
        label: 'Belum dibaca',
        badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
        dotClass: 'bg-rose-500',
      };
    case 'DIPROSES':
      return {
        label: 'Diproses',
        badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
        dotClass: 'bg-amber-500',
      };
    case 'SELESAI':
      return {
        label: 'Selesai',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
        dotClass: 'bg-emerald-500',
      };
  }
}

/**
 * Builds page numbers with ellipsis gaps for compact server-paginated navigation.
 */
export function buildPaginationSequence(
  currentPage: number,
  totalPages: number
): Array<number | 'ellipsis'> {
  if (totalPages <= 1) {
    return [1];
  }

  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const pages = new Set<number>([1, totalPages]);
  const start = Math.max(2, currentPage - 1);
  const end = Math.min(totalPages - 1, currentPage + 1);
  for (let p = start; p <= end; p += 1) {
    pages.add(p);
  }

  const sorted = Array.from(pages).sort((a, b) => a - b);
  const sequence: Array<number | 'ellipsis'> = [];

  for (let idx = 0; idx < sorted.length; idx += 1) {
    const page = sorted[idx];
    const prev = sorted[idx - 1];
    if (prev !== undefined) {
      if (page - prev === 2) {
        sequence.push(prev + 1);
      } else if (page - prev > 2) {
        sequence.push('ellipsis');
      }
    }
    sequence.push(page);
  }

  return sequence;
}
