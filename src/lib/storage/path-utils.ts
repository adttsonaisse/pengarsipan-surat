import path from 'node:path';

const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;
const WINDOWS_DRIVE_PREFIX_REGEX = /^[a-zA-Z]:/;
const UNSAFE_FILENAME_CHAR_REGEX = /[^a-zA-Z0-9._-]/g;
const MAX_FILENAME_LENGTH = 150;

function hasAbsolutePrefix(value: string): boolean {
  return (
    value.startsWith('/') ||
    value.startsWith('\\') ||
    path.isAbsolute(value) ||
    WINDOWS_DRIVE_PREFIX_REGEX.test(value)
  );
}

/**
 * Validates and splits a relative storage subfolder into safe non-traversing path segments.
 */
export function parseSafeSubfolder(subfolder: string): string[] {
  if (typeof subfolder !== 'string') {
    throw new Error('Subfolder penyimpanan tidak valid');
  }

  if (subfolder === '') {
    return [];
  }

  if (
    CONTROL_CHAR_REGEX.test(subfolder) ||
    hasAbsolutePrefix(subfolder) ||
    subfolder.trim() !== subfolder
  ) {
    throw new Error('Subfolder penyimpanan tidak valid');
  }

  const segments = subfolder.split(/[/\\]/);
  for (const segment of segments) {
    if (
      !segment ||
      segment === '.' ||
      segment === '..' ||
      segment.trim() !== segment
    ) {
      throw new Error('Subfolder penyimpanan mengandung segmen tidak valid');
    }
  }

  return segments;
}

/**
 * Rejects path-traversal sequences in filenames and normalizes unsafe characters.
 */
export function sanitizeStorageFilename(filename: string): string {
  if (typeof filename !== 'string') {
    throw new Error('Nama file tidak valid');
  }

  const trimmed = filename.trim();
  if (
    !trimmed ||
    trimmed === '.' ||
    trimmed === '..' ||
    CONTROL_CHAR_REGEX.test(filename) ||
    hasAbsolutePrefix(trimmed) ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..')
  ) {
    throw new Error('Nama file mengandung karakter atau path tidak valid');
  }

  const sanitized = trimmed.replace(UNSAFE_FILENAME_CHAR_REGEX, '_');
  if (!sanitized || sanitized === '.' || sanitized === '..' || sanitized.includes('..')) {
    throw new Error('Nama file tidak valid');
  }

  if (sanitized.length <= MAX_FILENAME_LENGTH) {
    return sanitized;
  }

  const ext = path.posix.extname(sanitized);
  const baseLimit = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  return `${sanitized.slice(0, baseLimit)}${ext}`;
}

/**
 * Validates a relative storage key into safe non-traversing path segments.
 */
export function parseSafeStorageKey(storageKey: string): string[] {
  if (typeof storageKey !== 'string') {
    throw new Error('Kunci penyimpanan tidak valid');
  }

  if (
    !storageKey ||
    CONTROL_CHAR_REGEX.test(storageKey) ||
    hasAbsolutePrefix(storageKey) ||
    storageKey.trim() !== storageKey
  ) {
    throw new Error('Kunci penyimpanan tidak valid');
  }

  const segments = storageKey.split(/[/\\]/);
  for (const segment of segments) {
    if (
      !segment ||
      segment === '.' ||
      segment === '..' ||
      segment.trim() !== segment
    ) {
      throw new Error('Kunci penyimpanan mengandung path tidak valid');
    }
  }

  return segments;
}

/**
 * Normalizes a root folder path like `/e-Arsip` into clean path segments.
 */
export function parseRootFolderSegments(rootFolder: string | null | undefined): string[] {
  const raw = (rootFolder ?? '/e-Arsip').trim();
  const segments = raw
    .split(/[/\\]+/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0 && segment !== '.' && segment !== '..');

  return segments.length > 0 ? segments : ['e-Arsip'];
}
