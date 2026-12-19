'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Inbox,
  Info,
  Loader2,
  MessageSquareText,
  RotateCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import { canAccess } from '@/lib/auth/permissions';
import type {
  DispositionListItem,
  DispositionStatusCounts,
  DispositionStatusFilter,
} from '@/lib/dispositions/service';

const DISPOSITION_PAGE_SIZE = 7;
import {
  formatLetterDateId,
  formatRecordedAtId,
  getDispositionBadgeMeta,
  getTodayJakartaIso,
} from '@/components/archive/letter-formatters';
import { DispositionFollowUpDrawer } from './DispositionFollowUpDrawer';

export type DisposisiListData = {
  items: DispositionListItem[];
  total: number;
  hasMore: boolean;
  counts: DispositionStatusCounts;
};

export type DisposisiFilters = {
  status: DispositionStatusFilter;
  q: string;
};

export type DisposisiClientProps = {
  userRole: UserRole;
  initialData: DisposisiListData;
  initialFilters: DisposisiFilters;
};

type ToastBanner = {
  type: 'success' | 'error';
  message: string;
};

const STATUS_TABS: ReadonlyArray<{
  key: DispositionStatusFilter;
  label: string;
  countKey: keyof DispositionStatusCounts;
  badgeClass: string;
  activeBadgeClass: string;
}> = [
  {
    key: 'ALL',
    label: 'Semua',
    countKey: 'all',
    badgeClass: 'bg-[#f1f5f9] text-[#475569]',
    activeBadgeClass: 'bg-white text-[#4338ca]',
  },
  {
    key: 'BELUM_DIBACA',
    label: 'Belum dibaca',
    countKey: 'belumDibaca',
    badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200',
    activeBadgeClass: 'bg-rose-600 text-white',
  },
  {
    key: 'DIPROSES',
    label: 'Diproses',
    countKey: 'diproses',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200',
    activeBadgeClass: 'bg-amber-500 text-white',
  },
  {
    key: 'SELESAI',
    label: 'Selesai',
    countKey: 'selesai',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    activeBadgeClass: 'bg-emerald-600 text-white',
  },
];

function buildDisposisiApiQuery(
  filters: DisposisiFilters,
  offset: number,
  limit: number
): string {
  const params = new URLSearchParams();
  params.set('status', filters.status);
  if (filters.q.trim()) {
    params.set('q', filters.q.trim());
  }
  params.set('offset', String(offset));
  params.set('limit', String(limit));
  return params.toString();
}

function buildDisposisiBrowserUrl(filters: DisposisiFilters): string {
  const params = new URLSearchParams();
  if (filters.status !== 'ALL') {
    params.set('status', filters.status);
  }
  if (filters.q.trim()) {
    params.set('q', filters.q.trim());
  }
  const qs = params.toString();
  return qs ? `/disposisi?${qs}` : '/disposisi';
}

function getDisposisiFilterKey(filters: DisposisiFilters): string {
  return `${filters.status}\0${filters.q}`;
}

export function DisposisiClient({
  userRole,
  initialData,
  initialFilters,
}: DisposisiClientProps) {
  const canCreateDisposition = canAccess(userRole, 'dispositions:create');

  const [syncedServerProps, setSyncedServerProps] = useState({
    data: initialData,
    filterKey: getDisposisiFilterKey(initialFilters),
  });
  const [serverSyncSeq, setServerSyncSeq] = useState(0);

  const [listData, setListData] = useState<DisposisiListData>(initialData);
  const [statusFilter, setStatusFilter] = useState<DispositionStatusFilter>(
    initialFilters.status
  );
  const [searchInput, setSearchInput] = useState(initialFilters.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialFilters.q);

  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [activeRecipientId, setActiveRecipientId] = useState<string | null>(
    null
  );
  const [toast, setToast] = useState<ToastBanner | null>(null);

  const nextServerFilterKey = getDisposisiFilterKey(initialFilters);
  const currentClientFilterKey = getDisposisiFilterKey({
    status: statusFilter,
    q: debouncedQuery,
  });

  if (
    syncedServerProps.data !== initialData ||
    syncedServerProps.filterKey !== nextServerFilterKey
  ) {
    const serverFilterChanged =
      syncedServerProps.filterKey !== nextServerFilterKey;
    const hasExpandedPagination =
      listData.items.length > initialData.items.length;
    const hasActiveClientFetch = isLoadingList || isLoadingMore;
    const clientAlreadyMatchesNextServerFilter =
      currentClientFilterKey === nextServerFilterKey;

    setSyncedServerProps({
      data: initialData,
      filterKey: nextServerFilterKey,
    });

    if (serverFilterChanged) {
      if (
        !(
          clientAlreadyMatchesNextServerFilter &&
          (hasExpandedPagination || hasActiveClientFetch)
        )
      ) {
        setListData(initialData);
        setStatusFilter(initialFilters.status);
        setSearchInput(initialFilters.q);
        setDebouncedQuery(initialFilters.q);
        setIsLoadingList(false);
        setIsLoadingMore(false);
        setListError(null);
        setServerSyncSeq((n) => n + 1);
      }
    } else if (
      !hasExpandedPagination &&
      !hasActiveClientFetch &&
      clientAlreadyMatchesNextServerFilter &&
      searchInput === initialFilters.q
    ) {
      setListData(initialData);
      setListError(null);
    }
  }

  const fetchAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef(0);
  const searchDebounceRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const latestQueryRef = useRef({
    status: statusFilter,
    q: debouncedQuery,
    loadedCount: listData.items.length,
  });

  useEffect(() => {
    latestQueryRef.current = {
      status: statusFilter,
      q: debouncedQuery,
      loadedCount: listData.items.length,
    };
  }, [statusFilter, debouncedQuery, listData.items.length]);

  const cancelPendingSearchDebounce = useCallback(() => {
    if (searchDebounceRef.current !== null) {
      window.clearTimeout(searchDebounceRef.current);
      searchDebounceRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (serverSyncSeq === 0) {
      return;
    }
    cancelPendingSearchDebounce();
    fetchAbortRef.current?.abort();
  }, [serverSyncSeq, cancelPendingSearchDebounce]);

  useEffect(() => {
    return () => {
      cancelPendingSearchDebounce();
      fetchAbortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [cancelPendingSearchDebounce]);

  function showToast(nextToast: ToastBanner, durationMs = 5000) {
    setToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }

  function syncBrowserUrl(filters: DisposisiFilters) {
    if (typeof window === 'undefined') {
      return;
    }
    window.history.replaceState(null, '', buildDisposisiBrowserUrl(filters));
  }

  const fetchDispositions = useCallback(
    async ({
      filters,
      offset,
      limit,
      mode,
    }: {
      filters: DisposisiFilters;
      offset: number;
      limit: number;
      mode: 'replace' | 'append';
    }) => {
      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const requestId = ++requestSeqRef.current;

      if (mode === 'append') {
        setIsLoadingMore(true);
      } else {
        setIsLoadingList(true);
      }
      setListError(null);

      try {
        const query = buildDisposisiApiQuery(filters, offset, limit);
        const response = await fetch(`/api/dispositions?${query}`, {
          method: 'GET',
          cache: 'no-store',
          signal: controller.signal,
        });

        const payload = (await response.json().catch(() => null)) as
          | (DisposisiListData & { error?: string })
          | null;

        if (requestId !== requestSeqRef.current) {
          return;
        }

        if (!response.ok || !payload) {
          setListError(payload?.error ?? 'Gagal memuat daftar disposisi');
          setIsLoadingList(false);
          setIsLoadingMore(false);
          return;
        }

        setListData((prev) => {
          if (mode === 'append') {
            const seenIds = new Set(prev.items.map((item) => item.recipientId));
            const nextItems = [...prev.items];
            for (const item of payload.items) {
              if (!seenIds.has(item.recipientId)) {
                nextItems.push(item);
                seenIds.add(item.recipientId);
              }
            }
            return {
              items: nextItems,
              total: payload.total,
              hasMore: payload.hasMore,
              counts: payload.counts,
            };
          }

          return {
            items: payload.items,
            total: payload.total,
            hasMore: payload.hasMore,
            counts: payload.counts,
          };
        });
        setIsLoadingList(false);
        setIsLoadingMore(false);
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        if (requestId === requestSeqRef.current) {
          setListError('Gagal terhubung ke server saat memuat disposisi');
          setIsLoadingList(false);
          setIsLoadingMore(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    function handleExternalRefresh() {
      cancelPendingSearchDebounce();
      const current = latestQueryRef.current;
      const reloadLimit = Math.min(
        100,
        Math.max(DISPOSITION_PAGE_SIZE, current.loadedCount)
      );
      void fetchDispositions({
        filters: { status: current.status, q: current.q },
        offset: 0,
        limit: reloadLimit,
        mode: 'replace',
      });
    }

    window.addEventListener(
      'earsip:dispositions-refresh',
      handleExternalRefresh
    );
    return () => {
      window.removeEventListener(
        'earsip:dispositions-refresh',
        handleExternalRefresh
      );
    };
  }, [cancelPendingSearchDebounce, fetchDispositions]);

  function applyFilters(nextFilters: DisposisiFilters) {
    cancelPendingSearchDebounce();
    setStatusFilter(nextFilters.status);
    setDebouncedQuery(nextFilters.q);
    syncBrowserUrl(nextFilters);
    void fetchDispositions({
      filters: nextFilters,
      offset: 0,
      limit: DISPOSITION_PAGE_SIZE,
      mode: 'replace',
    });
  }

  function handleTabChange(nextStatus: DispositionStatusFilter) {
    if (nextStatus === statusFilter) {
      return;
    }
    applyFilters({
      status: nextStatus,
      q: searchInput.trim(),
    });
  }

  function handleSearchChange(value: string) {
    setSearchInput(value);
    cancelPendingSearchDebounce();
    searchDebounceRef.current = window.setTimeout(() => {
      searchDebounceRef.current = null;
      applyFilters({
        status: statusFilter,
        q: value.trim(),
      });
    }, 260);
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    applyFilters({
      status: statusFilter,
      q: searchInput.trim(),
    });
  }

  function handleClearSearch() {
    cancelPendingSearchDebounce();
    setSearchInput('');
    if (debouncedQuery !== '') {
      applyFilters({
        status: statusFilter,
        q: '',
      });
    }
  }

  function handleLoadMore() {
    if (isLoadingList || isLoadingMore || !listData.hasMore) {
      return;
    }
    cancelPendingSearchDebounce();
    const activeFilters: DisposisiFilters = {
      status: statusFilter,
      q: searchInput.trim(),
    };
    setDebouncedQuery(activeFilters.q);
    void fetchDispositions({
      filters: activeFilters,
      offset: listData.items.length,
      limit: DISPOSITION_PAGE_SIZE,
      mode: 'append',
    });
  }

  function handleRefreshCurrent() {
    cancelPendingSearchDebounce();
    const activeFilters: DisposisiFilters = {
      status: statusFilter,
      q: debouncedQuery,
    };
    const reloadLimit = Math.min(
      100,
      Math.max(DISPOSITION_PAGE_SIZE, listData.items.length)
    );
    void fetchDispositions({
      filters: activeFilters,
      offset: 0,
      limit: reloadLimit,
      mode: 'replace',
    });
  }

  const todayIso = getTodayJakartaIso();
  const hasActiveFilter = statusFilter !== 'ALL' || debouncedQuery !== '';

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Disposisi
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">
            Pantau penerimaan dan progres tindak lanjut disposisi surat masuk
          </p>
        </div>
      </div>

      <div
        role="note"
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#c7d2fe] bg-[#eef2ff]/70 px-4 py-3 text-xs text-[#312e81]"
      >
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white text-[#4f46e5] ring-1 ring-[#c7d2fe]">
            <Info className="h-4 w-4" aria-hidden="true" />
          </div>
          <p className="font-semibold">Buat disposisi dari detail surat masuk</p>
        </div>
        {canCreateDisposition && (
          <Link
            href="/arsip-surat?letterType=MASUK"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#c7d2fe] bg-white px-3 py-1.5 text-xs font-semibold text-[#4338ca] transition-colors hover:bg-[#eef2ff]"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Buka Surat Masuk</span>
          </Link>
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
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4">
          <div
            role="tablist"
            aria-label="Filter status disposisi"
            className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[#f8fafc] p-1 ring-1 ring-[#e2e8f0]"
          >
            {STATUS_TABS.map((tab) => {
              const isSelected = statusFilter === tab.key;
              const countValue = listData.counts[tab.countKey];
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => handleTabChange(tab.key)}
                  className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#eef2ff] text-[#4338ca] shadow-2xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0f172a]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold ${
                      isSelected ? tab.activeBadgeClass : tab.badgeClass
                    }`}
                  >
                    {countValue.toLocaleString('id-ID')}
                  </span>
                </button>
              );
            })}
          </div>

          <form
            onSubmit={handleSearchSubmit}
            className="relative w-full sm:w-80"
          >
            <Search
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchInput}
              onChange={(event) => handleSearchChange(event.target.value)}
              placeholder="Cari Nomor Surat atau Penerima / Bagian..."
              aria-label="Cari Nomor Surat atau Penerima / Bagian"
              className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2 pr-8 pl-9 text-xs text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-1 text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </form>
        </div>

        {listError ? (
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
          >
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-bold text-[#0f172a]">
                Gagal memuat data disposisi
              </p>
              <p className="mt-1 text-xs text-rose-700">{listError}</p>
            </div>
            <button
              type="button"
              onClick={handleRefreshCurrent}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
            >
              <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat ulang</span>
            </button>
          </div>
        ) : isLoadingList ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 5 }).map((_, idx) => (
              <div
                key={idx}
                className="h-16 w-full animate-pulse rounded-xl bg-[#f8fafc]"
              />
            ))}
          </div>
        ) : listData.items.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f1f5f9] text-[#64748b]">
              <Inbox className="h-6 w-6" aria-hidden="true" />
            </div>
            <p className="text-sm font-bold text-[#0f172a]">
              {hasActiveFilter
                ? 'Tidak ada disposisi yang sesuai'
                : 'Belum ada disposisi tercatat'}
            </p>
            <p className="mt-1 max-w-md text-xs text-[#64748b]">
              {hasActiveFilter
                ? 'Ubah filter status atau kata kunci pencarian untuk melihat disposisi lainnya.'
                : 'Disposisi yang dikirimkan dari detail Surat Masuk akan muncul di halaman ini.'}
            </p>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  applyFilters({ status: 'ALL', q: '' });
                }}
                className="mt-4 cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f8fafc]"
              >
                Reset filter
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3">
                    Surat Masuk
                  </th>
                  <th scope="col" className="px-4 py-3 whitespace-nowrap">
                    Penerima / Bagian
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Instruksi
                  </th>
                  <th scope="col" className="px-4 py-3 whitespace-nowrap">
                    Batas Waktu
                  </th>
                  <th scope="col" className="px-4 py-3 whitespace-nowrap">
                    Status
                  </th>
                  <th
                    scope="col"
                    className="px-5 py-3 text-right whitespace-nowrap"
                  >
                    Buka
                  </th>
                </tr>
              </thead>

              <tbody className="divide-y divide-[#e2e8f0] text-sm">
                {listData.items.map((item) => {
                  const badge = getDispositionBadgeMeta(item.status);
                  const isUnread = item.status === 'BELUM_DIBACA';
                  const isOverdue = Boolean(
                    item.dueDate &&
                      item.status !== 'SELESAI' &&
                      item.dueDate < todayIso
                  );

                  return (
                    <tr
                      key={item.recipientId}
                      onClick={() => setActiveRecipientId(item.recipientId)}
                      className={`cursor-pointer transition-colors ${
                        isUnread
                          ? 'bg-[#fffcfc] hover:bg-rose-50/40'
                          : 'bg-white hover:bg-[#f8fafc]'
                      }`}
                    >
                      <td className="max-w-xs px-5 py-3.5 align-top">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#0f172a]">
                            {item.letterNumber}
                          </span>
                          <span className="text-[11px] text-[#64748b]">
                            · {formatRecordedAtId(item.createdAt)}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-1 text-sm font-semibold text-[#0f172a]">
                          {item.letterTitle}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <p className="text-xs font-semibold text-[#0f172a]">
                          {item.departmentName}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748b]">
                          {item.departmentPicName}
                        </p>
                      </td>

                      <td className="max-w-xs px-4 py-3.5 align-top">
                        <p className="line-clamp-2 text-xs leading-relaxed text-[#334155]">
                          {item.instruction}
                        </p>
                        {item.followUpNote && (
                          <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-[#4338ca]">
                            <MessageSquareText
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="line-clamp-1">
                              {item.followUpNote}
                            </span>
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap">
                        {item.dueDate ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Clock
                              className={`h-3.5 w-3.5 ${
                                isOverdue ? 'text-rose-600' : 'text-[#64748b]'
                              }`}
                              aria-hidden="true"
                            />
                            <span
                              className={
                                isOverdue
                                  ? 'font-semibold text-rose-700'
                                  : 'font-medium text-[#0f172a]'
                              }
                            >
                              {formatLetterDateId(item.dueDate)}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[#94a3b8]">-</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5 align-top whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`}
                            aria-hidden="true"
                          />
                          {badge.label}
                        </span>
                      </td>

                      <td
                        className="px-5 py-3.5 text-right align-top whitespace-nowrap"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={() => setActiveRecipientId(item.recipientId)}
                          aria-label={`Buka disposisi ${item.letterNumber} untuk ${item.departmentName}`}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                        >
                          <span>Buka</span>
                          <ChevronRight
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5">
          <p className="text-xs font-medium text-[#64748b]">
            Menampilkan {listData.items.length.toLocaleString('id-ID')} dari{' '}
            {listData.total.toLocaleString('id-ID')} disposisi
          </p>

          {listData.hasMore && (
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={isLoadingMore}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingMore && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin text-[#4f46e5]"
                  aria-hidden="true"
                />
              )}
              <span>
                {isLoadingMore ? 'Memuat...' : 'Muat lebih banyak'}
              </span>
            </button>
          )}
        </div>
      </div>

      <DispositionFollowUpDrawer
        recipientId={activeRecipientId}
        open={activeRecipientId !== null}
        onClose={() => setActiveRecipientId(null)}
        onSaved={() => {
          showToast({
            type: 'success',
            message: 'Tindak lanjut disposisi berhasil disimpan',
          });
        }}
        onReloaded={() => {
          handleRefreshCurrent();
        }}
      />
    </div>
  );
}
