import { normalizeLabel } from '@/lib/normalize';

export type DocumentTypeBadgeStyle = {
  badgeClass: string;
  dotClass: string;
};

const BADGE_STYLE_MAP: Record<string, DocumentTypeBadgeStyle> = {
  indigo: {
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
    dotClass: 'bg-indigo-500',
  },
  blue: {
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700',
    dotClass: 'bg-blue-500',
  },
  emerald: {
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    dotClass: 'bg-emerald-500',
  },
  amber: {
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-700',
    dotClass: 'bg-amber-500',
  },
  purple: {
    badgeClass: 'border-purple-200 bg-purple-50 text-purple-700',
    dotClass: 'bg-purple-500',
  },
  rose: {
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-700',
    dotClass: 'bg-rose-500',
  },
  teal: {
    badgeClass: 'border-teal-200 bg-teal-50 text-teal-700',
    dotClass: 'bg-teal-500',
  },
  slate: {
    badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
    dotClass: 'bg-slate-500',
  },
};

const DEFAULT_DOC_TYPE_ORDER = new Map<string, number>([
  ['proposal', 0],
  ['laporan', 1],
  ['sop', 2],
  ['kontrak', 3],
  ['notulen internal', 4],
  ['lainnya', 5],
]);

/**
 * Returns true when a trimmed query is non-empty and does not match any existing label after normalization.
 */
export function shouldShowCreateOption(
  query: string,
  existingNames: string[]
): boolean {
  const normalizedQuery = normalizeLabel(query);
  if (!normalizedQuery) {
    return false;
  }

  return !existingNames.some(
    (name) => normalizeLabel(name) === normalizedQuery
  );
}

/**
 * Maps a persisted document type `badgeColor` token to Tailwind badge and dot classes.
 */
export function getDocumentTypeBadgeStyle(
  badgeColor: string
): DocumentTypeBadgeStyle {
  return BADGE_STYLE_MAP[badgeColor.toLowerCase()] ?? BADGE_STYLE_MAP.slate;
}

/**
 * Orders standard seeded document types in PRD order followed by custom types alphabetically.
 */
export function sortDocumentTypesForDisplay<T extends { name: string }>(
  items: ReadonlyArray<T>
): T[] {
  return [...items].sort((a, b) => {
    const orderA = DEFAULT_DOC_TYPE_ORDER.get(normalizeLabel(a.name));
    const orderB = DEFAULT_DOC_TYPE_ORDER.get(normalizeLabel(b.name));

    if (orderA !== undefined && orderB !== undefined) {
      return orderA - orderB;
    }
    if (orderA !== undefined) {
      return -1;
    }
    if (orderB !== undefined) {
      return 1;
    }
    return a.name.localeCompare(b.name, 'id');
  });
}
