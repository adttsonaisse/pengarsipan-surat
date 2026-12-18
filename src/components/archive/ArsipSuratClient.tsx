'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FileSpreadsheet,
  FileText,
  Inbox,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Send,
  X,
} from 'lucide-react';
import type { LetterType, UserRole } from '@/db/schema';
import type { LetterCategoryItem } from '@/lib/archive/categories';
import type { LetterDetail, LetterListItem } from '@/lib/archive/letters';
import { canAccess } from '@/lib/auth/permissions';
import { useUploadModal } from '@/components/upload/UploadModalContext';
import { LetterDetailDrawer } from './LetterDetailDrawer';
import { LetterFormDrawer } from './LetterFormDrawer';
import {
  buildPaginationSequence,
  formatLetterDateId,
  formatRecordedAtId,
  formatSizeId,
  getDispositionBadgeMeta,
  getFileFormatLabel,
  LETTER_PAGE_SIZE,
} from './letter-formatters';

export type ArsipSuratListData = {
  items: LetterListItem[];
  total: number;
  counts: { masuk: number; keluar: number };
  page: number;
  pageSize: number;
};

export type ArsipSuratFilters = {
  letterType: LetterType;
  q: string;
  categoryId: string;
  dateFrom: string;
  dateTo: string;
  page: number;
};

export type ArsipSuratClientProps = {
  userRole: UserRole;
  initialCategories: LetterCategoryItem[];
  initialListData: ArsipSuratListData;
  initialFilters: ArsipSuratFilters;
};

type ToastBanner = {
  type: 'success' | 'warning' | 'error';
  message: string;
};

function buildApiQueryString(
  filters: ArsipSuratFilters,
  includePagination: boolean
): string {
  const params = new URLSearchParams();
  params.set('letterType', filters.letterType);
  if (filters.q) {
    params.set('q', filters.q);
  }
  if (filters.categoryId) {
    params.set('categoryId', filters.categoryId);
  }
  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }
  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo);
  }
  if (includePagination) {
    params.set('page', String(filters.page));
    params.set('pageSize', String(LETTER_PAGE_SIZE));
  }
  return params.toString();
}

function buildBrowserUrl(
  filters: ArsipSuratFilters,
  preserveFromUpload: boolean
): string {
  const params = new URLSearchParams();
  if (filters.letterType !== 'MASUK') {
    params.set('letterType', filters.letterType);
  }
  if (filters.q) {
    params.set('q', filters.q);
  }
  if (filters.categoryId) {
    params.set('categoryId', filters.categoryId);
  }
  if (filters.dateFrom) {
    params.set('dateFrom', filters.dateFrom);
  }
  if (filters.dateTo) {
    params.set('dateTo', filters.dateTo);
  }
  if (filters.page > 1) {
    params.set('page', String(filters.page));
  }
  if (preserveFromUpload) {
    params.set('fromUpload', '1');
  }
  const qs = params.toString();
  return qs ? `/arsip-surat?${qs}` : '/arsip-surat';
}

function parseDownloadFilename(
  contentDisposition: string | null,
  fallback: string
): string {
  if (!contentDisposition) {
    return fallback;
  }
  const match = /filename="?([^";\n]+)"?/i.exec(contentDisposition);
  return match?.[1]?.trim() || fallback;
}

export function ArsipSuratClient({
  userRole,
  initialCategories,
  initialListData,
  initialFilters,
}: ArsipSuratClientProps) {
  const searchParams = useSearchParams();
  const { uploadedQueue, setUploadedQueue, clearQueue } = useUploadModal();

  const canWrite = canAccess(userRole, 'letters:write');
  const canExport = canAccess(userRole, 'letters:export');

  const [syncedServerProps, setSyncedServerProps] = useState({
    categories: initialCategories,
    listData: initialListData,
    filters: initialFilters,
  });

  const [categories, setCategories] =
    useState<LetterCategoryItem[]>(initialCategories);
  const [listData, setListData] =
    useState<ArsipSuratListData>(initialListData);

  const [letterType, setLetterType] = useState<LetterType>(
    initialFilters.letterType
  );
  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialFilters.q);
  const [categoryId, setCategoryId] = useState(initialFilters.categoryId);
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
  const [dateTo, setDateTo] = useState(initialFilters.dateTo);
  const [page, setPage] = useState(initialFilters.page);

  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const [editingLetter, setEditingLetter] = useState<LetterDetail | null>(null);
  const [detailLetterId, setDetailLetterId] = useState<string | null>(null);
  const [queueProcessedCount, setQueueProcessedCount] = useState(0);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  if (
    syncedServerProps.categories !== initialCategories ||
    syncedServerProps.listData !== initialListData ||
    syncedServerProps.filters !== initialFilters
  ) {
    setSyncedServerProps({
      categories: initialCategories,
      listData: initialListData,
      filters: initialFilters,
    });
    setCategories(initialCategories);
    setListData(initialListData);
    setLetterType(initialFilters.letterType);
    setSearchInput(initialFilters.q);
    setDebouncedQuery(initialFilters.q);
    setCategoryId(initialFilters.categoryId);
    setDateFrom(initialFilters.dateFrom);
    setDateTo(initialFilters.dateTo);
    setPage(initialFilters.page);
    setListError(null);
    setIsLoadingList(false);
  }

  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const searchDebounceRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isFromUpload = searchParams.get('fromUpload') === '1';
  const isQueueActive = canWrite && isFromUpload && uploadedQueue.length > 0;
  const currentQueuedFile = isQueueActive ? uploadedQueue[0] : null;
  const queueProgress = isQueueActive
    ? {
        current: queueProcessedCount + 1,
        total: queueProcessedCount + uploadedQueue.length,
      }
    : null;

  const isFormDrawerOpen =
    isQueueActive || isCreateDrawerOpen || editingLetter !== null;

  function cancelPendingSearchDebounce() {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  }

  function showToast(nextToast: ToastBanner, durationMs = 5000) {
    setToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }

  useEffect(() => {
    cancelPendingSearchDebounce();
    fetchAbortRef.current?.abort();
  }, [initialCategories, initialListData, initialFilters]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      cancelPendingSearchDebounce();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  async function refreshCategories() {
    try {
      const response = await fetch('/api/letter-categories', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        categories?: LetterCategoryItem[];
      } | null;
      if (payload?.categories) {
        setCategories(payload.categories);
      }
    } catch {
      // Non-critical category refresh failure; existing options stay usable.
    }
  }

  function syncBrowserUrl(
    filters: ArsipSuratFilters,
    preserveFromUpload: boolean
  ) {
    if (typeof window === 'undefined') {
      return;
    }
    const targetUrl = buildBrowserUrl(filters, preserveFromUpload);
    window.history.replaceState(null, '', targetUrl);
  }

  async function fetchLetters(
    filters: ArsipSuratFilters,
    preserveFromUpload = false,
    allowClamp = true
  ) {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;
    const requestId = ++requestSeqRef.current;

    setIsLoadingList(true);
    setListError(null);

    try {
      const queryString = buildApiQueryString(filters, true);
      const response = await fetch(`/api/letters?${queryString}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as
        | (ArsipSuratListData & { error?: string })
        | null;

      if (requestId !== requestSeqRef.current) {
        return;
      }

      if (!response.ok || !payload) {
        setListError(payload?.error ?? 'Gagal memuat daftar arsip surat');
        setIsLoadingList(false);
        return;
      }

      const totalPages = Math.max(
        1,
        Math.ceil(payload.total / payload.pageSize)
      );
      if (
        allowClamp &&
        payload.items.length === 0 &&
        payload.total > 0 &&
        filters.page > totalPages
      ) {
        const clampedFilters: ArsipSuratFilters = {
          ...filters,
          page: totalPages,
        };
        setPage(totalPages);
        syncBrowserUrl(clampedFilters, preserveFromUpload);
        void fetchLetters(clampedFilters, preserveFromUpload, false);
        return;
      }

      setListData({
        items: payload.items,
        total: payload.total,
        counts: payload.counts,
        page: payload.page,
        pageSize: payload.pageSize,
      });
      setIsLoadingList(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      if (requestId === requestSeqRef.current) {
        setListError('Gagal terhubung ke server saat memuat arsip surat');
        setIsLoadingList(false);
      }
    }
  }

  function applyFilters(nextFilters: ArsipSuratFilters) {
    cancelPendingSearchDebounce();
    setLetterType(nextFilters.letterType);
    setDebouncedQuery(nextFilters.q);
    setCategoryId(nextFilters.categoryId);
    setDateFrom(nextFilters.dateFrom);
    setDateTo(nextFilters.dateTo);
    setPage(nextFilters.page);

    syncBrowserUrl(nextFilters, isQueueActive);
    void fetchLetters(nextFilters, isQueueActive);
  }

  function handleTabChange(nextType: LetterType) {
    if (nextType === letterType) {
      return;
    }
    applyFilters({
      letterType: nextType,
      q: searchInput.trim(),
      categoryId,
      dateFrom,
      dateTo,
      page: 1,
    });
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    cancelPendingSearchDebounce();
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      const trimmed = value.trim();
      applyFilters({
        letterType,
        q: trimmed,
        categoryId,
        dateFrom,
        dateTo,
        page: 1,
      });
    }, 260);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters({
      letterType,
      q: searchInput.trim(),
      categoryId,
      dateFrom,
      dateTo,
      page: 1,
    });
  }

  function handleClearSearch() {
    cancelPendingSearchDebounce();
    setSearchInput('');
    if (debouncedQuery !== '') {
      applyFilters({
        letterType,
        q: '',
        categoryId,
        dateFrom,
        dateTo,
        page: 1,
      });
    }
  }

  function handleResetFilters() {
    setSearchInput('');
    applyFilters({
      letterType,
      q: '',
      categoryId: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  }

  async function handleExportExcel() {
    if (!canExport || listData.total === 0 || isExporting) {
      return;
    }

    setIsExporting(true);
    try {
      const exportQuery = buildApiQueryString(
        {
          letterType,
          q: debouncedQuery,
          categoryId,
          dateFrom,
          dateTo,
          page: 1,
        },
        false
      );

      const response = await fetch(`/api/letters/export?${exportQuery}`, {
        method: 'GET',
        cache: 'no-store',
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        showToast({
          type: 'error',
          message: payload?.error ?? 'Gagal mengekspor data ke Excel',
        });
        setIsExporting(false);
        return;
      }

      const blob = await response.blob();
      const filename = parseDownloadFilename(
        response.headers.get('content-disposition'),
        `arsip-surat-${letterType.toLowerCase()}.xlsx`
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setIsExporting(false);
    } catch {
      showToast({
        type: 'error',
        message: 'Gagal terhubung ke server saat mengekspor Excel',
      });
      setIsExporting(false);
    }
  }

  function handleCloseFormDrawer() {
    if (isQueueActive) {
      const remainingIds = uploadedQueue.map((item) => item.id);
      clearQueue();
      setQueueProcessedCount(0);
      syncBrowserUrl(
        {
          letterType,
          q: debouncedQuery,
          categoryId,
          dateFrom,
          dateTo,
          page,
        },
        false
      );

      if (remainingIds.length > 0) {
        void Promise.allSettled(
          remainingIds.map((id) =>
            fetch(`/api/files/${id}`, { method: 'DELETE' })
          )
        ).then(() => {
          window.dispatchEvent(new Event('earsip:quota-refresh'));
        });
      }
      return;
    }

    setIsCreateDrawerOpen(false);
    setEditingLetter(null);
  }

  function handleLetterSaved({
    letter,
    mode,
    duplicateWarning,
  }: {
    letter: LetterDetail;
    mode: 'create' | 'edit';
    duplicateWarning?: string;
  }) {
    cancelPendingSearchDebounce();
    const activeQuery = searchInput.trim();
    const nextFilters: ArsipSuratFilters = {
      letterType: letter.letterType,
      q: activeQuery,
      categoryId,
      dateFrom,
      dateTo,
      page: mode === 'create' || letter.letterType !== letterType ? 1 : page,
    };

    if (isQueueActive) {
      const remainingAfterCurrent = uploadedQueue.length - 1;
      const savedIndex = queueProcessedCount + 1;

      if (remainingAfterCurrent > 0) {
        setQueueProcessedCount(savedIndex);
        setUploadedQueue((prev) => prev.slice(1));
        setLetterType(letter.letterType);
        setDebouncedQuery(activeQuery);
        setPage(1);
        syncBrowserUrl(nextFilters, true);
        void fetchLetters(nextFilters, true);
        void refreshCategories();

        showToast(
          duplicateWarning
            ? {
                type: 'warning',
                message: `File ${savedIndex} tersimpan. ${duplicateWarning}`,
              }
            : {
                type: 'success',
                message: `File ${savedIndex} tersimpan, lanjut ke file berikutnya`,
              }
        );
        return;
      }

      clearQueue();
      setQueueProcessedCount(0);
      setLetterType(letter.letterType);
      setDebouncedQuery(activeQuery);
      setPage(1);
      syncBrowserUrl(nextFilters, false);
      void fetchLetters(nextFilters, false);
      void refreshCategories();

      showToast(
        duplicateWarning
          ? {
              type: 'warning',
              message: `Arsip tersimpan. ${duplicateWarning}`,
            }
          : {
              type: 'success',
              message:
                savedIndex > 1
                  ? `${savedIndex} arsip surat berhasil disimpan`
                  : 'Arsip surat berhasil disimpan',
            }
      );
      return;
    }

    setIsCreateDrawerOpen(false);
    setEditingLetter(null);
    applyFilters(nextFilters);
    void refreshCategories();

    if (duplicateWarning) {
      showToast({
        type: 'warning',
        message: `Arsip tersimpan. ${duplicateWarning}`,
      });
    } else {
      showToast({
        type: 'success',
        message:
          mode === 'edit'
            ? 'Perubahan arsip surat berhasil disimpan'
            : 'Arsip surat berhasil disimpan',
      });
    }
  }

  function handleLetterDeleted() {
    cancelPendingSearchDebounce();
    const activeQuery = searchInput.trim();
    const currentFilters: ArsipSuratFilters = {
      letterType,
      q: activeQuery,
      categoryId,
      dateFrom,
      dateTo,
      page,
    };
    setDebouncedQuery(activeQuery);
    syncBrowserUrl(currentFilters, isQueueActive);
    void fetchLetters(currentFilters, isQueueActive);
    void refreshCategories();
    showToast({
      type: 'success',
      message: 'Arsip surat berhasil dihapus',
    });
  }

  const hasActiveFilters =
    debouncedQuery !== '' ||
    categoryId !== '' ||
    dateFrom !== '' ||
    dateTo !== '';

  const totalPages = Math.max(
    1,
    Math.ceil(listData.total / listData.pageSize)
  );
  const paginationSequence = buildPaginationSequence(page, totalPages);

  const startItem =
    listData.total === 0 ? 0 : (listData.page - 1) * listData.pageSize + 1;
  const endItem = Math.min(listData.page * listData.pageSize, listData.total);
  const typeLabelLower =
    letterType === 'MASUK' ? 'surat masuk' : 'surat keluar';
  const showDispositionCol = letterType === 'MASUK';

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Arsip Surat
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">
            Kelola catatan Surat Masuk dan Surat Keluar resmi instansi
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {canExport && (
            <button
              type="button"
              onClick={handleExportExcel}
              disabled={listData.total === 0 || isExporting}
              title={
                listData.total === 0
                  ? 'Tidak ada data untuk diekspor'
                  : 'Ekspor daftar sesuai filter aktif ke Excel (.xlsx)'
              }
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-sm font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isExporting ? (
                <Loader2
                  className="h-4 w-4 animate-spin text-[#4f46e5]"
                  aria-hidden="true"
                />
              ) : (
                <FileSpreadsheet
                  className="h-4 w-4 text-emerald-600"
                  aria-hidden="true"
                />
              )}
              <span>{isExporting ? 'Mengekspor...' : 'Ekspor Excel'}</span>
            </button>
          )}

          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setEditingLetter(null);
                setIsCreateDrawerOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Surat</span>
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : toast.type === 'warning'
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : toast.type === 'warning' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4">
          <div
            role="tablist"
            aria-label="Jenis arsip surat"
            className="inline-flex rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1"
          >
            {(
              [
                {
                  value: 'MASUK',
                  label: 'Surat Masuk',
                  count: listData.counts.masuk,
                },
                {
                  value: 'KELUAR',
                  label: 'Surat Keluar',
                  count: listData.counts.keluar,
                },
              ] as const
            ).map((tab) => {
              const active = letterType === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleTabChange(tab.value)}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-white text-[#4338ca] shadow-2xs ring-1 ring-[#e2e8f0]'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active
                        ? 'bg-[#eef2ff] text-[#4338ca]'
                        : 'bg-[#e2e8f0]/70 text-[#475569]'
                    }`}
                  >
                    {tab.count.toLocaleString('id-ID')}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <form
              onSubmit={handleSearchSubmit}
              className="relative w-full sm:w-64"
            >
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={searchInput}
                onChange={(event) => handleSearchChange(event.target.value)}
                placeholder="Cari nomor atau perihal..."
                aria-label="Cari nomor surat atau judul"
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2 pr-8 pl-9 text-xs text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  aria-label="Hapus kata kunci pencarian"
                  className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </form>

            <select
              value={categoryId}
              onChange={(event) =>
                applyFilters({
                  letterType,
                  q: searchInput.trim(),
                  categoryId: event.target.value,
                  dateFrom,
                  dateTo,
                  page: 1,
                })
              }
              aria-label="Filter kategori surat"
              className="rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
            >
              <option value="">Semua kategori</option>
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.name}
                </option>
              ))}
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
                    letterType,
                    q: searchInput.trim(),
                    categoryId,
                    dateFrom: event.target.value,
                    dateTo,
                    page: 1,
                  })
                }
                aria-label="Tanggal surat dari"
                className="bg-transparent text-xs text-[#0f172a] focus:outline-none"
              />
              <span className="text-xs text-[#94a3b8]">–</span>
              <input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) =>
                  applyFilters({
                    letterType,
                    q: searchInput.trim(),
                    categoryId,
                    dateFrom,
                    dateTo: event.target.value,
                    page: 1,
                  })
                }
                aria-label="Tanggal surat sampai"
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

        {listError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-5 py-3 text-xs font-medium text-rose-700"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{listError}</span>
            </div>
            <button
              type="button"
              onClick={() =>
                applyFilters({
                  letterType,
                  q: searchInput.trim(),
                  categoryId,
                  dateFrom,
                  dateTo,
                  page,
                })
              }
              className="cursor-pointer rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
            >
              Coba lagi
            </button>
          </div>
        )}

        <div className="relative overflow-x-auto">
          {isLoadingList && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/55 backdrop-blur-[0.5px]"
            >
              <div className="inline-flex items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] shadow-sm">
                <Loader2
                  className="h-4 w-4 animate-spin text-[#4f46e5]"
                  aria-hidden="true"
                />
                <span>Memuat data...</span>
              </div>
            </div>
          )}

          {listData.items.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f1f5f9] text-[#64748b]">
                {hasActiveFilters ? (
                  <Search className="h-5 w-5" aria-hidden="true" />
                ) : (
                  <Inbox className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <h2 className="text-sm font-bold text-[#0f172a]">
                {hasActiveFilters
                  ? 'Tidak ada surat yang cocok dengan filter'
                  : letterType === 'MASUK'
                    ? 'Belum ada Surat Masuk tercatat'
                    : 'Belum ada Surat Keluar tercatat'}
              </h2>
              <p className="mt-1 max-w-md text-xs text-[#64748b]">
                {hasActiveFilters
                  ? 'Ubah kata kunci pencarian, kategori, atau rentang tanggal surat untuk menampilkan hasil.'
                  : canWrite
                    ? `Klik "Tambah Surat" untuk mencatat ${typeLabelLower} baru ke dalam arsip digital.`
                    : `Belum ada ${typeLabelLower} yang dicatat saat ini.`}
              </p>

              <div className="mt-4">
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={handleResetFilters}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Reset filter</span>
                  </button>
                ) : canWrite ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingLetter(null);
                      setIsCreateDrawerOpen(true);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Surat</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3.5 whitespace-nowrap">
                    Nomor Surat
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Judul / Perihal
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    {letterType === 'KELUAR' ? 'Tujuan / Penerima' : 'Pengirim'}
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tgl. Surat
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tgl. Rekam
                  </th>
                  {showDispositionCol && (
                    <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                      Disposisi
                    </th>
                  )}
                  <th
                    scope="col"
                    className="px-5 py-3.5 text-right whitespace-nowrap"
                  >
                    Aksi
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#e2e8f0] text-sm">
                {listData.items.map((item) => {
                  const formatLabel = getFileFormatLabel(
                    item.fileAsset.mimeType,
                    item.fileAsset.originalFilename
                  );
                  const dispositionMeta = getDispositionBadgeMeta(
                    item.dispositionStatus
                  );

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setDetailLetterId(item.id)}
                      className="cursor-pointer transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-[#0f172a]">
                          {item.letterNumber}
                        </span>
                      </td>

                      <td className="max-w-xs px-4 py-3.5 align-top">
                        <p className="line-clamp-1 font-semibold text-[#0f172a]">
                          {item.title}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                            {item.categoryName}
                          </span>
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
                              {formatSizeId(item.fileAsset.storedSizeBytes)}
                            </span>
                          </span>
                        </div>
                      </td>

                      <td className="max-w-[180px] px-4 py-3.5 align-top">
                        <span className="line-clamp-2 text-xs font-medium text-[#334155]">
                          {item.senderOrRecipient}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs font-medium whitespace-nowrap text-[#334155]">
                        {formatLetterDateId(item.letterDate)}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-[#64748b]">
                        {formatRecordedAtId(item.recordedAt)}
                      </td>

                      {showDispositionCol && (
                        <td className="px-4 py-3.5 align-top whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${dispositionMeta.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${dispositionMeta.dotClass}`}
                              aria-hidden="true"
                            />
                            {dispositionMeta.label}
                          </span>
                        </td>
                      )}

                      <td
                        className="px-5 py-3.5 text-right align-top whitespace-nowrap"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailLetterId(item.id)}
                            aria-label={`Lihat ${item.title}`}
                            title="Lihat detail & pratinjau"
                            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                          >
                            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Lihat</span>
                          </button>
                          <a
                            href={`/api/files/${item.fileAsset.id}/download`}
                            download={item.fileAsset.originalFilename}
                            aria-label={`Download ${item.fileAsset.originalFilename}`}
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
            {listData.total === 0
              ? `Menampilkan 0 ${typeLabelLower}`
              : `Menampilkan ${startItem}–${endItem} dari ${listData.total.toLocaleString('id-ID')} ${typeLabelLower}`}
          </p>

          {totalPages > 1 && (
            <nav
              aria-label="Navigasi halaman arsip surat"
              className="flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() =>
                  applyFilters({
                    letterType,
                    q: searchInput.trim(),
                    categoryId,
                    dateFrom,
                    dateTo,
                    page: page - 1,
                  })
                }
                disabled={page <= 1 || isLoadingList}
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
                          letterType,
                          q: searchInput.trim(),
                          categoryId,
                          dateFrom,
                          dateTo,
                          page: entry,
                        });
                      }
                    }}
                    disabled={isLoadingList}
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
                    letterType,
                    q: searchInput.trim(),
                    categoryId,
                    dateFrom,
                    dateTo,
                    page: page + 1,
                  })
                }
                disabled={page >= totalPages || isLoadingList}
                aria-label="Halaman berikutnya"
                className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-45"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>
      </div>

      {letterType === 'MASUK' && canAccess(userRole, 'dispositions:create') && (
        <div className="flex items-center gap-2 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-xs text-[#64748b]">
          <Send className="h-3.5 w-3.5 shrink-0 text-[#4f46e5]" aria-hidden="true" />
          <span>
            Tip: Klik baris atau tombol <span className="font-semibold text-[#0f172a]">Lihat</span> pada Surat Masuk untuk membuka detail dan mengirim disposisi.
          </span>
        </div>
      )}

      <LetterFormDrawer
        open={isFormDrawerOpen}
        onClose={handleCloseFormDrawer}
        categories={categories}
        onCategoryCreated={(created) => {
          setCategories((prev) => {
            if (prev.some((c) => c.id === created.id)) {
              return prev;
            }
            return [...prev, { id: created.id, name: created.name, count: 0 }].sort(
              (a, b) => a.name.localeCompare(b.name, 'id')
            );
          });
        }}
        initialLetter={isQueueActive ? null : editingLetter}
        defaultLetterType={letterType}
        queuedFile={currentQueuedFile}
        queueProgress={queueProgress}
        onSaved={handleLetterSaved}
      />

      <LetterDetailDrawer
        letterId={detailLetterId}
        open={detailLetterId !== null}
        onClose={() => setDetailLetterId(null)}
        userRole={userRole}
        onEdit={
          canWrite
            ? (letter) => {
                setDetailLetterId(null);
                setEditingLetter(letter);
              }
            : undefined
        }
        onDeleted={handleLetterDeleted}
      />
    </div>
  );
}
