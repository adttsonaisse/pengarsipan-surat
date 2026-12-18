'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderPlus,
  Loader2,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type { LetterCategoryItem } from '@/lib/archive/categories';
import type { DocumentTypeItem } from '@/lib/archive/document-types';
import type { LetterDetail } from '@/lib/archive/letters';
import type { OtherDocumentDetail } from '@/lib/archive/other-documents';
import type {
  UnifiedSearchKind,
  UnifiedSearchRow,
  UnifiedSearchSort,
} from '@/lib/archive/search';
import { canAccess } from '@/lib/auth/permissions';
import {
  AddCategoryModal,
  type CreatedLetterCategory,
} from '@/components/archive/AddCategoryModal';
import {
  AddDocumentTypeModal,
  type CreatedDocumentType,
} from '@/components/archive/AddDocumentTypeModal';
import {
  getDocumentTypeBadgeStyle,
  sortDocumentTypesForDisplay,
} from '@/components/archive/doc-type-matcher';
import { LetterDetailDrawer } from '@/components/archive/LetterDetailDrawer';
import { LetterFormDrawer } from '@/components/archive/LetterFormDrawer';
import {
  buildPaginationSequence,
  formatLetterDateId,
  formatRecordedAtId,
  formatSizeId,
  getFileFormatLabel,
} from '@/components/archive/letter-formatters';
import { OtherDocDetailDrawer } from '@/components/archive/OtherDocDetailDrawer';
import { OtherDocFormDrawer } from '@/components/archive/OtherDocFormDrawer';

export const SEARCH_PAGE_SIZE = 10;

export type PencarianFilters = {
  q: string;
  kind: UnifiedSearchKind;
  categoryOrTypeId: string;
  dateFrom: string;
  dateTo: string;
  sort: UnifiedSearchSort;
  page: number;
};

export type PencarianSearchData = {
  items: UnifiedSearchRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type PencarianClientProps = {
  userRole: UserRole;
  initialCategories: LetterCategoryItem[];
  initialDocumentTypes: DocumentTypeItem[];
  initialSearchData: PencarianSearchData;
  initialFilters: PencarianFilters;
};

type ToastBanner = {
  type: 'success' | 'error';
  message: string;
};

const KIND_SEGMENTS: ReadonlyArray<{
  value: UnifiedSearchKind;
  label: string;
}> = [
  { value: 'ALL', label: 'Semua' },
  { value: 'MASUK', label: 'Surat Masuk' },
  { value: 'KELUAR', label: 'Surat Keluar' },
  { value: 'DOKUMEN', label: 'Dokumen Lain' },
];

function buildSearchQueryString(
  filters: PencarianFilters,
  includeDefaults: boolean
): string {
  const params = new URLSearchParams();
  if (filters.q) {
    params.set('q', filters.q);
  }
  if (includeDefaults || filters.kind !== 'ALL') {
    params.set('kind', filters.kind);
  }
  if (filters.categoryOrTypeId) {
    params.set('categoryOrTypeId', filters.categoryOrTypeId);
  }
  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }
  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo);
  }
  if (includeDefaults || filters.sort !== 'newest') {
    params.set('sort', filters.sort);
  }
  if (includeDefaults || filters.page > 1) {
    params.set('page', String(filters.page));
  }
  if (includeDefaults) {
    params.set('pageSize', String(SEARCH_PAGE_SIZE));
  }
  return params.toString();
}

function buildBrowserUrl(filters: PencarianFilters): string {
  const qs = buildSearchQueryString(filters, false);
  return qs ? `/pencarian?${qs}` : '/pencarian';
}

function getKindBadgeMeta(kind: UnifiedSearchRow['kind']): {
  label: string;
  badgeClass: string;
} {
  switch (kind) {
    case 'MASUK':
      return {
        label: 'Surat Masuk',
        badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'KELUAR':
      return {
        label: 'Surat Keluar',
        badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
      };
    case 'DOKUMEN':
      return {
        label: 'Dokumen Lain',
        badgeClass: 'border-slate-200 bg-slate-100 text-slate-700',
      };
  }
}

export function PencarianClient({
  userRole,
  initialCategories,
  initialDocumentTypes,
  initialSearchData,
  initialFilters,
}: PencarianClientProps) {
  const canAddCategory = canAccess(userRole, 'categories:write');
  const canAddDocType = canAccess(userRole, 'documents:write');
  const canWriteLetters = canAccess(userRole, 'letters:write');
  const canWriteDocs = canAccess(userRole, 'documents:write');

  const [syncedServerProps, setSyncedServerProps] = useState({
    categories: initialCategories,
    documentTypes: initialDocumentTypes,
    searchData: initialSearchData,
    filters: initialFilters,
  });

  const [categories, setCategories] =
    useState<LetterCategoryItem[]>(initialCategories);
  const [documentTypes, setDocumentTypes] =
    useState<DocumentTypeItem[]>(initialDocumentTypes);
  const [searchData, setSearchData] =
    useState<PencarianSearchData>(initialSearchData);

  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [activeQuery, setActiveQuery] = useState(initialFilters.q);
  const [kind, setKind] = useState<UnifiedSearchKind>(initialFilters.kind);
  const [categoryOrTypeId, setCategoryOrTypeId] = useState(
    initialFilters.categoryOrTypeId
  );
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
  const [dateTo, setDateTo] = useState(initialFilters.dateTo);
  const [sort, setSort] = useState<UnifiedSearchSort>(initialFilters.sort);
  const [page, setPage] = useState(initialFilters.page);

  const [isLoading, setIsLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [isAddDocTypeOpen, setIsAddDocTypeOpen] = useState(false);

  const [detailLetterId, setDetailLetterId] = useState<string | null>(null);
  const [detailDocId, setDetailDocId] = useState<string | null>(null);
  const [editingLetter, setEditingLetter] = useState<LetterDetail | null>(null);
  const [editingDoc, setEditingDoc] = useState<OtherDocumentDetail | null>(
    null
  );

  if (
    syncedServerProps.categories !== initialCategories ||
    syncedServerProps.documentTypes !== initialDocumentTypes ||
    syncedServerProps.searchData !== initialSearchData ||
    syncedServerProps.filters !== initialFilters
  ) {
    setSyncedServerProps({
      categories: initialCategories,
      documentTypes: initialDocumentTypes,
      searchData: initialSearchData,
      filters: initialFilters,
    });
    setCategories(initialCategories);
    setDocumentTypes(initialDocumentTypes);
    setSearchData(initialSearchData);
    setSearchInput(initialFilters.q);
    setActiveQuery(initialFilters.q);
    setKind(initialFilters.kind);
    setCategoryOrTypeId(initialFilters.categoryOrTypeId);
    setDateFrom(initialFilters.dateFrom);
    setDateTo(initialFilters.dateTo);
    setSort(initialFilters.sort);
    setPage(initialFilters.page);
    setSearchError(null);
    setIsLoading(false);
  }

  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  const sortedDocumentTypes = useMemo(
    () => sortDocumentTypesForDisplay(documentTypes),
    [documentTypes]
  );

  useEffect(() => {
    fetchAbortRef.current?.abort();
  }, [
    initialCategories,
    initialDocumentTypes,
    initialSearchData,
    initialFilters,
  ]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(nextToast: ToastBanner, durationMs = 5000) {
    setToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }

  function syncBrowserUrl(filters: PencarianFilters) {
    if (typeof window === 'undefined') {
      return;
    }
    window.history.replaceState(null, '', buildBrowserUrl(filters));
  }

  async function fetchSearchResults(filters: PencarianFilters) {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const requestId = ++requestSeqRef.current;

    setIsLoading(true);
    setSearchError(null);

    try {
      const queryString = buildSearchQueryString(filters, true);
      const response = await fetch(`/api/search?${queryString}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as
        | (PencarianSearchData & { error?: string })
        | null;

      if (requestId !== requestSeqRef.current) {
        return;
      }

      if (!response.ok || !payload) {
        setSearchError(payload?.error ?? 'Gagal melakukan pencarian arsip');
        setIsLoading(false);
        return;
      }

      setSearchData({
        items: payload.items,
        total: payload.total,
        page: payload.page,
        pageSize: payload.pageSize,
      });
      if (payload.page !== filters.page) {
        const clampedFilters = { ...filters, page: payload.page };
        setPage(payload.page);
        syncBrowserUrl(clampedFilters);
      }
      setIsLoading(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      if (requestId === requestSeqRef.current) {
        setSearchError('Gagal terhubung ke server saat melakukan pencarian');
        setIsLoading(false);
      }
    }
  }

  function applyFilters(nextFilters: PencarianFilters) {
    setActiveQuery(nextFilters.q);
    setKind(nextFilters.kind);
    setCategoryOrTypeId(nextFilters.categoryOrTypeId);
    setDateFrom(nextFilters.dateFrom);
    setDateTo(nextFilters.dateTo);
    setSort(nextFilters.sort);
    setPage(nextFilters.page);

    syncBrowserUrl(nextFilters);
    void fetchSearchResults(nextFilters);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters({
      q: searchInput.trim(),
      kind,
      categoryOrTypeId,
      dateFrom,
      dateTo,
      sort,
      page: 1,
    });
  }

  function handleClearSearch() {
    setSearchInput('');
    if (activeQuery !== '') {
      applyFilters({
        q: '',
        kind,
        categoryOrTypeId,
        dateFrom,
        dateTo,
        sort,
        page: 1,
      });
    }
  }

  function handleKindChange(nextKind: UnifiedSearchKind) {
    if (nextKind === kind) {
      return;
    }

    let nextCategoryOrTypeId = categoryOrTypeId;
    if (nextCategoryOrTypeId) {
      const isLetterCategory = categories.some(
        (c) => c.id === nextCategoryOrTypeId
      );
      const isDocType = documentTypes.some(
        (d) => d.id === nextCategoryOrTypeId
      );
      if (
        (nextKind === 'DOKUMEN' && !isDocType) ||
        ((nextKind === 'MASUK' || nextKind === 'KELUAR') && !isLetterCategory)
      ) {
        nextCategoryOrTypeId = '';
      }
    }

    applyFilters({
      q: searchInput.trim(),
      kind: nextKind,
      categoryOrTypeId: nextCategoryOrTypeId,
      dateFrom,
      dateTo,
      sort,
      page: 1,
    });
  }

  function handleResetFilters() {
    setSearchInput('');
    applyFilters({
      q: '',
      kind: 'ALL',
      categoryOrTypeId: '',
      dateFrom: '',
      dateTo: '',
      sort: 'newest',
      page: 1,
    });
  }

  function handleCategoryCreated(created: CreatedLetterCategory) {
    setCategories((prev) => {
      if (prev.some((c) => c.id === created.id)) {
        return prev;
      }
      return [...prev, { id: created.id, name: created.name, count: 0 }].sort(
        (a, b) => a.name.localeCompare(b.name, 'id')
      );
    });
    showToast({
      type: 'success',
      message: `Kategori "${created.name}" berhasil ditambahkan`,
    });
  }

  function handleDocumentTypeCreated(created: CreatedDocumentType) {
    setDocumentTypes((prev) => {
      if (prev.some((d) => d.id === created.id)) {
        return prev;
      }
      return [
        ...prev,
        {
          id: created.id,
          name: created.name,
          badgeColor: created.badgeColor,
          count: 0,
        },
      ];
    });
    showToast({
      type: 'success',
      message: `Jenis dokumen "${created.name}" berhasil ditambahkan`,
    });
  }

  function refreshCurrentSearch() {
    void fetchSearchResults({
      q: activeQuery,
      kind,
      categoryOrTypeId,
      dateFrom,
      dateTo,
      sort,
      page,
    });
  }

  const hasActiveFilters =
    activeQuery !== '' ||
    kind !== 'ALL' ||
    categoryOrTypeId !== '' ||
    dateFrom !== '' ||
    dateTo !== '' ||
    sort !== 'newest';

  const totalPages = Math.max(
    1,
    Math.ceil(searchData.total / searchData.pageSize)
  );
  const paginationSequence = buildPaginationSequence(page, totalPages);
  const startItem =
    searchData.total === 0
      ? 0
      : (searchData.page - 1) * searchData.pageSize + 1;
  const endItem = Math.min(
    searchData.page * searchData.pageSize,
    searchData.total
  );

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Pencarian
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">
            Temukan Surat Masuk, Surat Keluar, dan Dokumen Lain dalam satu
            pencarian terpadu
          </p>
        </div>

        {(canAddDocType || canAddCategory) && (
          <div className="flex flex-wrap items-center gap-2.5">
            {canAddDocType && (
              <button
                type="button"
                onClick={() => setIsAddDocTypeOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
              >
                <FolderPlus
                  className="h-4 w-4 text-[#4f46e5]"
                  aria-hidden="true"
                />
                <span>+ Jenis Dokumen</span>
              </button>
            )}

            {canAddCategory && (
              <button
                type="button"
                onClick={() => setIsAddCategoryOpen(true)}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-sm font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
              >
                <Tag className="h-4 w-4 text-[#4f46e5]" aria-hidden="true" />
                <span>+ Kategori</span>
              </button>
            )}
          </div>
        )}
      </div>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup pemberitahuan"
            className="cursor-pointer rounded p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="rounded-2xl border border-[#e2e8f0] bg-white shadow-2xs">
        <div className="space-y-4 border-b border-[#e2e8f0] p-5">
          <form
            onSubmit={handleSearchSubmit}
            role="search"
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Cari judul, nomor surat, pengirim, atau keterangan..."
                aria-label="Kata kunci pencarian arsip"
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2.5 pr-9 pl-10 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Hapus kata kunci"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1 text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#4f46e5] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Search className="h-4 w-4" aria-hidden="true" />
              <span>Cari</span>
            </button>
          </form>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filter jenis arsip"
              className="inline-flex flex-wrap rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1"
            >
              {KIND_SEGMENTS.map((segment) => {
                const active = kind === segment.value;
                return (
                  <button
                    key={segment.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleKindChange(segment.value)}
                    className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? 'bg-white text-[#4338ca] shadow-2xs ring-1 ring-[#e2e8f0]'
                        : 'text-[#64748b] hover:text-[#0f172a]'
                    }`}
                  >
                    {segment.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={categoryOrTypeId}
                onChange={(event) =>
                  applyFilters({
                    q: searchInput.trim(),
                    kind,
                    categoryOrTypeId: event.target.value,
                    dateFrom,
                    dateTo,
                    sort,
                    page: 1,
                  })
                }
                aria-label="Filter kategori atau jenis"
                className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
              >
                <option value="">Semua kategori / jenis</option>
                {kind === 'ALL' ? (
                  <>
                    {categories.length > 0 && (
                      <optgroup label="Kategori Surat">
                        {categories.map((cat) => (
                          <option key={cat.id} value={cat.id}>
                            {cat.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                    {sortedDocumentTypes.length > 0 && (
                      <optgroup label="Jenis Dokumen">
                        {sortedDocumentTypes.map((dt) => (
                          <option key={dt.id} value={dt.id}>
                            {dt.name}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </>
                ) : kind === 'DOKUMEN' ? (
                  sortedDocumentTypes.map((dt) => (
                    <option key={dt.id} value={dt.id}>
                      {dt.name}
                    </option>
                  ))
                ) : (
                  categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))
                )}
              </select>

              <div className="flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-2.5 py-1.5">
                <span className="text-[11px] font-medium text-[#64748b]">
                  Tanggal:
                </span>
                <input
                  type="date"
                  value={dateFrom}
                  max={dateTo || undefined}
                  onChange={(event) =>
                    applyFilters({
                      q: searchInput.trim(),
                      kind,
                      categoryOrTypeId,
                      dateFrom: event.target.value,
                      dateTo,
                      sort,
                      page: 1,
                    })
                  }
                  aria-label="Rentang tanggal dari"
                  className="bg-transparent text-xs text-[#0f172a] focus:outline-none"
                />
                <span className="text-xs text-[#94a3b8]">–</span>
                <input
                  type="date"
                  value={dateTo}
                  min={dateFrom || undefined}
                  onChange={(event) =>
                    applyFilters({
                      q: searchInput.trim(),
                      kind,
                      categoryOrTypeId,
                      dateFrom,
                      dateTo: event.target.value,
                      sort,
                      page: 1,
                    })
                  }
                  aria-label="Rentang tanggal sampai"
                  className="bg-transparent text-xs text-[#0f172a] focus:outline-none"
                />
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e2e8f0] bg-[#f8fafc]/60 px-5 py-3">
          <p className="text-xs font-medium text-[#64748b]">
            {activeQuery ? (
              <>
                <span className="font-bold text-[#0f172a]">
                  {searchData.total.toLocaleString('id-ID')}
                </span>{' '}
                hasil untuk “
                <span className="font-semibold text-[#0f172a]">
                  {activeQuery}
                </span>
                ”
              </>
            ) : (
              <>
                Menampilkan{' '}
                <span className="font-bold text-[#0f172a]">
                  {searchData.total.toLocaleString('id-ID')}
                </span>{' '}
                arsip
              </>
            )}
          </p>

          <div className="flex items-center gap-2">
            <select
              value={sort}
              onChange={(event) =>
                applyFilters({
                  q: searchInput.trim(),
                  kind,
                  categoryOrTypeId,
                  dateFrom,
                  dateTo,
                  sort: event.target.value as UnifiedSearchSort,
                  page: 1,
                })
              }
              aria-label="Urutkan hasil pencarian"
              className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
            >
              <option value="newest">Urutkan: Terbaru</option>
              <option value="oldest">Urutkan: Terlama</option>
              <option value="title_asc">Urutkan: Judul A–Z</option>
            </select>
          </div>
        </div>

        {searchError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-medium text-rose-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{searchError}</span>
            </div>
            <button
              type="button"
              onClick={refreshCurrentSearch}
              className="cursor-pointer rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
            >
              Coba lagi
            </button>
          </div>
        )}

        <div className="relative overflow-x-auto">
          {isLoading && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/55 backdrop-blur-[0.5px]"
            >
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] shadow-sm">
                <Loader2
                  className="h-4 w-4 animate-spin text-[#4f46e5]"
                  aria-hidden="true"
                />
                <span>Mencari arsip...</span>
              </div>
            </div>
          )}

          {searchData.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f1f5f9] text-[#64748b]">
                <Search className="h-5 w-5" aria-hidden="true" />
              </div>
              <h2 className="text-sm font-bold text-[#0f172a]">
                {hasActiveFilters
                  ? 'Tidak ada hasil yang cocok'
                  : 'Belum ada arsip tersimpan'}
              </h2>
              <p className="mt-1 max-w-md text-xs text-[#64748b]">
                {hasActiveFilters
                  ? 'Ubah kata kunci pencarian, jenis arsip, kategori, atau rentang tanggal lalu coba lagi.'
                  : 'Arsip Surat Masuk, Surat Keluar, dan Dokumen Lain yang disimpan akan muncul di sini.'}
              </p>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset filter</span>
                </button>
              )}
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3.5">
                    Judul
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Jenis
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Kategori / Jenis
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tanggal
                  </th>
                  <th
                    scope="col"
                    className="px-5 py-3.5 text-right whitespace-nowrap"
                  >
                    Aksi
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#e2e8f0] text-sm">
                {searchData.items.map((row) => {
                  const kindMeta = getKindBadgeMeta(row.kind);
                  const formatLabel = getFileFormatLabel(
                    row.fileAsset.mimeType,
                    row.fileAsset.originalFilename
                  );
                  const docBadgeStyle =
                    row.kind === 'DOKUMEN'
                      ? getDocumentTypeBadgeStyle(row.badgeColor ?? 'slate')
                      : null;

                  function openDetailDrawer() {
                    if (row.kind === 'DOKUMEN') {
                      setDetailLetterId(null);
                      setDetailDocId(row.id);
                    } else {
                      setDetailDocId(null);
                      setDetailLetterId(row.id);
                    }
                  }

                  return (
                    <tr
                      key={`${row.kind}-${row.id}`}
                      onClick={openDetailDrawer}
                      className="cursor-pointer transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="max-w-md px-5 py-3.5 align-top">
                        <p className="line-clamp-1 font-semibold text-[#0f172a]">
                          {row.title}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#64748b]">
                          {row.kind === 'DOKUMEN' ? (
                            <span className="font-medium text-[#94a3b8]">—</span>
                          ) : (
                            <span className="font-mono font-semibold text-[#475569]">
                              {row.letterNumber}
                            </span>
                          )}
                          {row.senderOrRecipient && (
                            <>
                              <span className="text-[#cbd5e1]">·</span>
                              <span className="line-clamp-1 max-w-[200px]">
                                {row.senderOrRecipient}
                              </span>
                            </>
                          )}
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                            {formatLabel === 'PDF' ? (
                              <FileText
                                className="h-3 w-3 text-[#4f46e5]"
                                aria-hidden="true"
                              />
                            ) : (
                              <FileImage
                                className="h-3 w-3 text-sky-600"
                                aria-hidden="true"
                              />
                            )}
                            <span>{formatLabel}</span>
                            <span className="text-[#94a3b8]">·</span>
                            <span>
                              {formatSizeId(row.fileAsset.storedSizeBytes)}
                            </span>
                          </span>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${kindMeta.badgeClass}`}
                        >
                          {kindMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        {docBadgeStyle ? (
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${docBadgeStyle.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${docBadgeStyle.dotClass}`}
                              aria-hidden="true"
                            />
                            <span>{row.categoryOrTypeName}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2.5 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                            {row.categoryOrTypeName}
                          </span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="text-xs font-medium text-[#334155]">
                          {row.effectiveDate
                            ? formatLetterDateId(row.effectiveDate)
                            : '-'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#94a3b8]">
                          {formatRecordedAtId(row.recordedAt)}
                        </p>
                      </td>

                      <td
                        className="px-5 py-3.5 text-right align-top whitespace-nowrap"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={openDetailDrawer}
                            aria-label={`Lihat ${row.title}`}
                            title="Lihat detail & pratinjau"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lihat</span>
                          </button>
                          <a
                            href={`/api/files/${row.fileAsset.id}/download`}
                            download={row.fileAsset.originalFilename}
                            aria-label={`Download ${row.fileAsset.originalFilename}`}
                            title="Unduh file"
                            className="inline-flex items-center justify-center rounded-lg border border-[#e2e8f0] bg-white p-1.5 text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                          >
                            <Download
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] px-5 py-3.5">
          <p className="text-xs font-medium text-[#64748b]">
            {searchData.total === 0
              ? 'Menampilkan 0 hasil'
              : `Menampilkan ${startItem}–${endItem} dari ${searchData.total.toLocaleString('id-ID')} hasil`}
          </p>

          {totalPages > 1 && (
            <nav
              aria-label="Navigasi halaman pencarian"
              className="flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() =>
                  applyFilters({
                    q: searchInput.trim(),
                    kind,
                    categoryOrTypeId,
                    dateFrom,
                    dateTo,
                    sort,
                    page: page - 1,
                  })
                }
                disabled={page <= 1 || isLoading}
                aria-label="Halaman sebelumnya"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>

              {paginationSequence.map((entry, idx) =>
                entry === 'ellipsis' ? (
                  <span
                    key={`ellipsis-${idx}`}
                    className="px-1.5 text-xs font-semibold text-[#94a3b8]"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={entry}
                    type="button"
                    onClick={() => {
                      if (entry !== page) {
                        applyFilters({
                          q: searchInput.trim(),
                          kind,
                          categoryOrTypeId,
                          dateFrom,
                          dateTo,
                          sort,
                          page: entry,
                        });
                      }
                    }}
                    disabled={isLoading}
                    aria-current={entry === page ? 'page' : undefined}
                    className={`inline-flex h-8 min-w-[32px] cursor-pointer items-center justify-center rounded-lg px-2 text-xs font-semibold transition-colors ${
                      entry === page
                        ? 'bg-[#4f46e5] text-white shadow-2xs'
                        : 'border border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc]'
                    }`}
                  >
                    {entry}
                  </button>
                )
              )}

              <button
                type="button"
                onClick={() =>
                  applyFilters({
                    q: searchInput.trim(),
                    kind,
                    categoryOrTypeId,
                    dateFrom,
                    dateTo,
                    sort,
                    page: page + 1,
                  })
                }
                disabled={page >= totalPages || isLoading}
                aria-label="Halaman berikutnya"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>
      </div>

      <AddCategoryModal
        open={isAddCategoryOpen}
        onClose={() => setIsAddCategoryOpen(false)}
        onCreated={handleCategoryCreated}
        existingCategories={categories}
      />

      <AddDocumentTypeModal
        open={isAddDocTypeOpen}
        onClose={() => setIsAddDocTypeOpen(false)}
        onCreated={handleDocumentTypeCreated}
        existingDocumentTypes={documentTypes}
      />

      <LetterDetailDrawer
        letterId={detailLetterId}
        open={detailLetterId !== null}
        onClose={() => setDetailLetterId(null)}
        userRole={userRole}
        onEdit={
          canWriteLetters
            ? (letter) => {
                setDetailLetterId(null);
                setEditingLetter(letter);
              }
            : undefined
        }
        onDeleted={() => {
          refreshCurrentSearch();
          showToast({
            type: 'success',
            message: 'Arsip surat berhasil dihapus',
          });
        }}
      />

      <OtherDocDetailDrawer
        documentId={detailDocId}
        open={detailDocId !== null}
        onClose={() => setDetailDocId(null)}
        userRole={userRole}
        onEdit={
          canWriteDocs
            ? (doc) => {
                setDetailDocId(null);
                setEditingDoc(doc);
              }
            : undefined
        }
        onDeleted={() => {
          refreshCurrentSearch();
          showToast({
            type: 'success',
            message: 'Dokumen lain berhasil dihapus',
          });
        }}
      />

      <LetterFormDrawer
        open={editingLetter !== null}
        onClose={() => setEditingLetter(null)}
        categories={categories}
        onCategoryCreated={handleCategoryCreated}
        initialLetter={editingLetter}
        onSaved={() => {
          setEditingLetter(null);
          refreshCurrentSearch();
          showToast({
            type: 'success',
            message: 'Perubahan arsip surat berhasil disimpan',
          });
        }}
      />

      <OtherDocFormDrawer
        open={editingDoc !== null}
        onClose={() => setEditingDoc(null)}
        documentTypes={documentTypes}
        onDocumentTypeCreated={handleDocumentTypeCreated}
        initialDocument={editingDoc}
        onSaved={() => {
          setEditingDoc(null);
          refreshCurrentSearch();
          showToast({
            type: 'success',
            message: 'Perubahan dokumen lain berhasil disimpan',
          });
        }}
      />
    </div>
  );
}
