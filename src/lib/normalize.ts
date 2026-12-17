/**
 * Normalizes category or document-type labels for case- and whitespace-insensitive uniqueness checks.
 */
export function normalizeLabel(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}
