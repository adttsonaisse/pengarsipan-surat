'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type { DocumentTypeItem } from '@/lib/archive/document-types';
import type {
  OtherDocumentDetail,
  OtherDocumentListItem,
} from '@/lib/archive/other-documents';
import { canAccess } from '@/lib/auth/permissions';
import { useUploadModal } from '@/components/upload/UploadModalContext';
import {
  AddDocumentTypeModal,
  type CreatedDocumentType,
} from './AddDocumentTypeModal';
import {
  getDocumentTypeBadgeStyle,
  sortDocumentTypesForDisplay,
} from './doc-type-matcher';
import {
  buildPaginationSequence,
  formatRecordedAtId,
  formatSizeId,
  getFileFormatLabel,
  LETTER_PAGE_SIZE,
} from './letter-formatters';
import { OtherDocDetailDrawer } from './OtherDocDetailDrawer';
import { OtherDocFormDrawer } from './OtherDocFormDrawer';

export type DokumenLainListData = {
  items: OtherDocumentListItem[];
  total: number;
  totalAll: number;
  page: number;
  pageSize: number;
};

export type DokumenLainFilters = {
  q: string;
  documentTypeId: string;
  page: number;
};

export type DokumenLainClientProps = {
  userRole: UserRole;
  initialDocumentTypes: DocumentTypeItem[];
  initialListData: DokumenLainListData;
  initialFilters: DokumenLainFilters;
};

type ToastBanner = {
  type: 'success' | 'error';
  message: string;
};

function buildApiQueryString(filters: DokumenLainFilters): string {
  const params = new URLSearchParams();
  if (filters.q) {
    params.set('q', filters.q);
  }
  if (filters.documentTypeId) {
    params.set('documentTypeId', filters.documentTypeId);
  }
  params.set('page', String(filters.page));
  params.set('pageSize', String(LETTER_PAGE_SIZE));
  return params.toString();
}

function buildBrowserUrl(
  filters: DokumenLainFilters,
  preserveFromUpload: boolean
): string {
  const params = new URLSearchParams();
  if (filters.q) {
    params.set('q', filters.q);
  }
  if (filters.documentTypeId) {
    params.set('documentTypeId', filters.documentTypeId);
  }
  if (filters.page > 1) {
    params.set('page', String(filters.page));
  }
  if (preserveFromUpload) {
    params.set('fromUpload', '1');
  }
  const qs = params.toString();
  return qs ? `/dokumen-lain?${qs}` : '/dokumen-lain';
}

export function DokumenLainClient({
  userRole,
  initialDocumentTypes,
  initialListData,
  initialFilters,
}: DokumenLainClientProps) {
  const searchParams = useSearchParams();
  const { uploadedQueue, setUploadedQueue, clearQueue } = useUploadModal();

  const canWrite = canAccess(userRole, 'documents:write');

  const [syncedServerProps, setSyncedServerProps] = useState({
    documentTypes: initialDocumentTypes,
    listData: initialListData,
    filters: initialFilters,
  });

  const [documentTypes, setDocumentTypes] =
    useState<DocumentTypeItem[]>(initialDocumentTypes);
  const [listData, setListData] =
    useState<DokumenLainListData>(initialListData);

  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialFilters.q);
  const [documentTypeId, setDocumentTypeId] = useState(
    initialFilters.documentTypeId
  );
  const [page, setPage] = useState(initialFilters.page);

  const [isLoadingList, setIsLoadingList] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const [isAddTypeModalOpen, setIsAddTypeModalOpen] = useState(false);
  const [isCreateDrawerOpen, setIsCreateDrawerOpen] = useState(false);
  const [editingDocument, setEditingDocument] =
    useState<OtherDocumentDetail | null>(null);
  const [detailDocumentId, setDetailDocumentId] = useState<string | null>(null);
  const [queueProcessedCount, setQueueProcessedCount] = useState(0);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  if (
    syncedServerProps.documentTypes !== initialDocumentTypes ||
    syncedServerProps.listData !== initialListData ||
    syncedServerProps.filters !== initialFilters
  ) {
    setSyncedServerProps({
      documentTypes: initialDocumentTypes,
      listData: initialListData,
      filters: initialFilters,
    });
    setDocumentTypes(initialDocumentTypes);
    setListData(initialListData);
    setSearchInput(initialFilters.q);
    setDebouncedQuery(initialFilters.q);
    setDocumentTypeId(initialFilters.documentTypeId);
    setPage(initialFilters.page);
    setListError(null);
    setIsLoadingList(false);
  }

  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const searchDebounceRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const sortedDocumentTypes = useMemo(
    () => sortDocumentTypesForDisplay(documentTypes),
    [documentTypes]
  );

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
    isQueueActive || isCreateDrawerOpen || editingDocument !== null;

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
  }, [initialDocumentTypes, initialListData, initialFilters]);

  useEffect(() => {
    return () => {
      fetchAbortRef.current?.abort();
      cancelPendingSearchDebounce();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  async function refreshDocumentTypes() {
    try {
      const response = await fetch('/api/document-types', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        documentTypes?: DocumentTypeItem[];
      } | null;
      if (payload?.documentTypes) {
        setDocumentTypes(payload.documentTypes);
      }
    } catch {
      // Non-critical refresh failure; existing chips stay usable.
    }
  }

  function syncBrowserUrl(
    filters: DokumenLainFilters,
    preserveFromUpload: boolean
  ) {
    if (typeof window === 'undefined') {
      return;
    }
    const targetUrl = buildBrowserUrl(filters, preserveFromUpload);
    window.history.replaceState(null, '', targetUrl);
  }

  async function fetchDocuments(
    filters: DokumenLainFilters,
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
      const queryString = buildApiQueryString(filters);
      const response = await fetch(`/api/documents?${queryString}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as
        | (DokumenLainListData & { error?: string })
        | null;

      if (requestId !== requestSeqRef.current) {
        return;
      }

      if (!response.ok || !payload) {
        setListError(payload?.error ?? 'Gagal memuat daftar dokumen lain');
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
        const clampedFilters: DokumenLainFilters = {
          ...filters,
          page: totalPages,
        };
        setPage(totalPages);
        syncBrowserUrl(clampedFilters, preserveFromUpload);
        void fetchDocuments(clampedFilters, preserveFromUpload, false);
        return;
      }

      setListData({
        items: payload.items,
        total: payload.total,
        totalAll: payload.totalAll,
        page: payload.page,
        pageSize: payload.pageSize,
      });
      setIsLoadingList(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      if (requestId === requestSeqRef.current) {
        setListError('Gagal terhubung ke server saat memuat dokumen lain');
        setIsLoadingList(false);
      }
    }
  }

  function applyFilters(nextFilters: DokumenLainFilters) {
    cancelPendingSearchDebounce();
    setDebouncedQuery(nextFilters.q);
    setDocumentTypeId(nextFilters.documentTypeId);
    setPage(nextFilters.page);

    syncBrowserUrl(nextFilters, isQueueActive);
    void fetchDocuments(nextFilters, isQueueActive);
  }

  function handleChipChange(nextTypeId: string) {
    if (nextTypeId === documentTypeId) {
      return;
    }
    applyFilters({
      q: searchInput.trim(),
      documentTypeId: nextTypeId,
      page: 1,
    });
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    cancelPendingSearchDebounce();
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      applyFilters({
        q: value.trim(),
        documentTypeId,
        page: 1,
      });
    }, 260);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters({
      q: searchInput.trim(),
      documentTypeId,
      page: 1,
    });
  }

  function handleClearSearch() {
    cancelPendingSearchDebounce();
    setSearchInput('');
    if (debouncedQuery !== '') {
      applyFilters({
        q: '',
        documentTypeId,
        page: 1,
      });
    }
  }

  function handleResetFilters() {
    setSearchInput('');
    applyFilters({
      q: '',
      documentTypeId: '',
      page: 1,
    });
  }

  function handleDocumentTypeAdded(created: CreatedDocumentType) {
    setDocumentTypes((prev) => {
      if (prev.some((item) => item.id === created.id)) {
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
  }

  function handleCloseFormDrawer() {
    if (isQueueActive) {
      const remainingIds = uploadedQueue.map((item) => item.id);
      clearQueue();
      setQueueProcessedCount(0);
      syncBrowserUrl(
        {
          q: debouncedQuery,
          documentTypeId,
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
    setEditingDocument(null);
  }

  function handleDocumentSaved({
    document: savedDoc,
    mode,
  }: {
    document: OtherDocumentDetail;
    mode: 'create' | 'edit';
  }) {
    cancelPendingSearchDebounce();
    const activeQuery = searchInput.trim();
    const nextTypeId =
      mode === 'create' &&
      documentTypeId !== '' &&
      documentTypeId !== savedDoc.documentTypeId
        ? ''
        : documentTypeId;

    const nextFilters: DokumenLainFilters = {
      q: activeQuery,
      documentTypeId: nextTypeId,
      page: mode === 'create' ? 1 : page,
    };

    if (isQueueActive) {
      const remainingAfterCurrent = uploadedQueue.length - 1;
      const savedIndex = queueProcessedCount + 1;

      if (remainingAfterCurrent > 0) {
        setQueueProcessedCount(savedIndex);
        setUploadedQueue((prev) => prev.slice(1));
        setDebouncedQuery(activeQuery);
        setDocumentTypeId(nextTypeId);
        setPage(1);
        syncBrowserUrl(nextFilters, true);
        void fetchDocuments(nextFilters, true);
        void refreshDocumentTypes();

        showToast({
          type: 'success',
          message: `File ${savedIndex} tersimpan, lanjut ke file berikutnya`,
        });
        return;
      }

      clearQueue();
      setQueueProcessedCount(0);
      setDebouncedQuery(activeQuery);
      setDocumentTypeId(nextTypeId);
      setPage(1);
      syncBrowserUrl(nextFilters, false);
      void fetchDocuments(nextFilters, false);
      void refreshDocumentTypes();

      showToast({
        type: 'success',
        message:
          savedIndex > 1
            ? `${savedIndex} dokumen lain berhasil disimpan`
            : 'Dokumen lain berhasil disimpan',
      });
      return;
    }

    setIsCreateDrawerOpen(false);
    setEditingDocument(null);
    applyFilters(nextFilters);
    void refreshDocumentTypes();

    showToast({
      type: 'success',
      message:
        mode === 'edit'
          ? 'Perubahan dokumen lain berhasil disimpan'
          : 'Dokumen lain berhasil disimpan',
    });
  }

  function handleDocumentDeleted() {
    cancelPendingSearchDebounce();
    const activeQuery = searchInput.trim();
    const currentFilters: DokumenLainFilters = {
      q: activeQuery,
      documentTypeId,
      page,
    };
    setDebouncedQuery(activeQuery);
    syncBrowserUrl(currentFilters, isQueueActive);
    void fetchDocuments(currentFilters, isQueueActive);
    void refreshDocumentTypes();
    showToast({
      type: 'success',
      message: 'Dokumen lain berhasil dihapus',
    });
  }

  const hasActiveFilters = debouncedQuery !== '' || documentTypeId !== '';
  const activeTypeLabel = useMemo(() => {
    if (!documentTypeId) {
      return null;
    }
    return (
      documentTypes.find((item) => item.id === documentTypeId)?.name ?? null
    );
  }, [documentTypeId, documentTypes]);

  const totalPages = Math.max(
    1,
    Math.ceil(listData.total / listData.pageSize)
  );
  const paginationSequence = buildPaginationSequence(page, totalPages);

  const startItem =
    listData.total === 0 ? 0 : (listData.page - 1) * listData.pageSize + 1;
  const endItem = Math.min(listData.page * listData.pageSize, listData.total);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Dokumen Lain
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">
            Kelola arsip proposal, laporan, SOP, kontrak, notulen internal, dan
            dokumen non-surat lainnya
          </p>
        </div>

        {canWrite && (
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setIsAddTypeModalOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2.5 text-sm font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
            >
              <Plus className="h-4 w-4 text-[#4f46e5]" aria-hidden="true" />
              <span>Jenis Dokumen</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingDocument(null);
                setIsCreateDrawerOpen(true);
              }}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Tambah Dokumen</span>
            </button>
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
        <div className="space-y-3.5 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="group"
              aria-label="Filter jenis dokumen"
              className="flex flex-wrap items-center gap-2"
            >
              <button
                type="button"
                aria-pressed={documentTypeId === ''}
                onClick={() => handleChipChange('')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  documentTypeId === ''
                    ? 'border-[#4f46e5] bg-[#eef2ff] text-[#4338ca]'
                    : 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569] hover:border-[#cbd5e1] hover:bg-white hover:text-[#0f172a]'
                }`}
              >
                <span>Semua</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                    documentTypeId === ''
                      ? 'bg-white text-[#4338ca]'
                      : 'bg-[#e2e8f0]/80 text-[#475569]'
                  }`}
                >
                  {listData.totalAll.toLocaleString('id-ID')}
                </span>
              </button>

              {sortedDocumentTypes.map((dt) => {
                const active = documentTypeId === dt.id;
                const badgeStyle = getDocumentTypeBadgeStyle(dt.badgeColor);
                return (
                  <button
                    key={dt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleChipChange(dt.id)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? `${badgeStyle.badgeClass} ring-1 ring-current/25`
                        : 'border-[#e2e8f0] bg-white text-[#475569] hover:border-[#cbd5e1] hover:bg-[#f8fafc] hover:text-[#0f172a]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${badgeStyle.dotClass}`}
                      aria-hidden="true"
                    />
                    <span>{dt.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[11px] font-bold ${
                        active
                          ? 'bg-white/80 text-current'
                          : 'bg-[#f1f5f9] text-[#64748b]'
                      }`}
                    >
                      {dt.count.toLocaleString('id-ID')}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex w-full items-center gap-2.5 sm:w-auto">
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
                  placeholder="Cari judul dokumen..."
                  aria-label="Cari judul dokumen"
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

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset</span>
                </button>
              )}
            </div>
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
                  q: searchInput.trim(),
                  documentTypeId,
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
                  <FolderOpen className="h-5 w-5" aria-hidden="true" />
                )}
              </div>
              <h2 className="text-sm font-bold text-[#0f172a]">
                {hasActiveFilters
                  ? 'Tidak ada dokumen yang cocok dengan filter'
                  : 'Belum ada Dokumen Lain tercatat'}
              </h2>
              <p className="mt-1 max-w-md text-xs text-[#64748b]">
                {hasActiveFilters
                  ? activeTypeLabel
                    ? `Belum ada dokumen berjenis ${activeTypeLabel} yang sesuai dengan pencarian saat ini.`
                    : 'Ubah kata kunci pencarian atau pilih jenis dokumen lain untuk menampilkan hasil.'
                  : canWrite
                    ? 'Klik "Tambah Dokumen" untuk mengarsipkan proposal, laporan, SOP, kontrak, atau dokumen non-surat lainnya.'
                    : 'Belum ada dokumen lain yang dicatat saat ini.'}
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
                      setEditingDocument(null);
                      setIsCreateDrawerOpen(true);
                    }}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Dokumen</span>
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3.5">
                    Judul Dokumen
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Jenis Dokumen
                  </th>
                  <th scope="col" className="px-4 py-3.5">
                    Keterangan
                  </th>
                  <th scope="col" className="px-4 py-3.5 whitespace-nowrap">
                    Tgl. Rekam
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
                {listData.items.map((item) => {
                  const formatLabel = getFileFormatLabel(
                    item.fileAsset.mimeType,
                    item.fileAsset.originalFilename
                  );
                  const badgeStyle = getDocumentTypeBadgeStyle(
                    item.documentType.badgeColor
                  );

                  return (
                    <tr
                      key={item.id}
                      onClick={() => setDetailDocumentId(item.id)}
                      className="cursor-pointer transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="max-w-sm px-5 py-3.5 align-top">
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#e2e8f0] bg-[#f8fafc]">
                            {formatLabel === 'PDF' ? (
                              <FileText
                                className="h-4 w-4 text-[#4f46e5]"
                                aria-hidden="true"
                              />
                            ) : (
                              <FileImage
                                className="h-4 w-4 text-sky-600"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="line-clamp-1 font-semibold text-[#0f172a]">
                              {item.title}
                            </p>
                            <p className="mt-0.5 text-[11px] font-medium text-[#64748b]">
                              {formatLabel} ·{' '}
                              {formatSizeId(item.fileAsset.storedSizeBytes)}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badgeStyle.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${badgeStyle.dotClass}`}
                            aria-hidden="true"
                          />
                          <span>{item.documentType.name}</span>
                        </span>
                      </td>

                      <td className="max-w-xs px-4 py-3.5 align-top">
                        <span className="line-clamp-2 text-xs text-[#475569]">
                          {item.notes || '-'}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-[#64748b]">
                        {formatRecordedAtId(item.recordedAt)}
                      </td>

                      <td
                        className="px-5 py-3.5 text-right align-top whitespace-nowrap"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDetailDocumentId(item.id)}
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
              ? 'Menampilkan 0 dokumen'
              : `Menampilkan ${startItem}–${endItem} dari ${listData.total.toLocaleString('id-ID')} dokumen`}
          </p>

          {totalPages > 1 && (
            <nav
              aria-label="Navigasi halaman dokumen lain"
              className="flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() =>
                  applyFilters({
                    q: searchInput.trim(),
                    documentTypeId,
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
                          q: searchInput.trim(),
                          documentTypeId,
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
                    q: searchInput.trim(),
                    documentTypeId,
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

      <AddDocumentTypeModal
        open={isAddTypeModalOpen}
        onClose={() => setIsAddTypeModalOpen(false)}
        existingDocumentTypes={documentTypes}
        onCreated={(created) => {
          handleDocumentTypeAdded(created);
          void refreshDocumentTypes();
          showToast({
            type: 'success',
            message: `Jenis dokumen "${created.name}" berhasil ditambahkan`,
          });
        }}
      />

      <OtherDocFormDrawer
        open={isFormDrawerOpen}
        onClose={handleCloseFormDrawer}
        documentTypes={documentTypes}
        onDocumentTypeCreated={(created) => {
          handleDocumentTypeAdded(created);
        }}
        initialDocument={isQueueActive ? null : editingDocument}
        queuedFile={currentQueuedFile}
        queueProgress={queueProgress}
        onSaved={handleDocumentSaved}
      />

      <OtherDocDetailDrawer
        documentId={detailDocumentId}
        open={detailDocumentId !== null}
        onClose={() => setDetailDocumentId(null)}
        userRole={userRole}
        onEdit={
          canWrite
            ? (doc) => {
                setDetailDocumentId(null);
                setEditingDocument(doc);
              }
            : undefined
        }
        onDeleted={handleDocumentDeleted}
      />
    </div>
  );
}
