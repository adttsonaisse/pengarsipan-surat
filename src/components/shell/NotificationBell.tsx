'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CheckCheck,
  Loader2,
  RotateCw,
  Send,
} from 'lucide-react';
import type { NotificationItem } from '@/lib/notifications/service';
import { formatRelativeTimeId } from '@/components/archive/letter-formatters';

export type NotificationBellProps = {
  initialUnreadCount?: number;
};

export function NotificationBell({
  initialUnreadCount = 0,
}: NotificationBellProps) {
  const router = useRouter();

  const [syncedServerCount, setSyncedServerCount] =
    useState(initialUnreadCount);
  const [unreadCount, setUnreadCount] = useState(initialUnreadCount);

  if (syncedServerCount !== initialUnreadCount) {
    setSyncedServerCount(initialUnreadCount);
    setUnreadCount(initialUnreadCount);
  }

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const fetchAbortRef = useRef<AbortController | null>(null);

  const fetchNotifications = useCallback(async (showSpinner: boolean) => {
    fetchAbortRef.current?.abort();
    const controller = new AbortController();
    fetchAbortRef.current = controller;

    if (showSpinner) {
      setIsLoading(true);
    }
    setErrorMessage(null);

    try {
      const response = await fetch('/api/notifications?limit=20', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => null)) as {
        items?: NotificationItem[];
        unreadCount?: number;
        error?: string;
      } | null;

      if (controller.signal.aborted) {
        return;
      }

      if (!response.ok || !payload?.items) {
        setErrorMessage(payload?.error ?? 'Gagal memuat notifikasi');
        setIsLoading(false);
        return;
      }

      setItems(payload.items);
      if (typeof payload.unreadCount === 'number') {
        setUnreadCount(payload.unreadCount);
      }
      setHasLoaded(true);
      setIsLoading(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setErrorMessage('Gagal terhubung ke server saat memuat notifikasi');
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      void fetchNotifications(false);
    }, 0);

    function handleRefresh() {
      void fetchNotifications(false);
    }

    window.addEventListener('earsip:dispositions-refresh', handleRefresh);
    return () => {
      window.clearTimeout(initialTimer);
      fetchAbortRef.current?.abort();
      window.removeEventListener('earsip:dispositions-refresh', handleRefresh);
    };
  }, [fetchNotifications]);

  useEffect(() => {
    if (!open) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  function handleToggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen) {
      void fetchNotifications(!hasLoaded);
    }
  }

  async function handleNotificationClick(item: NotificationItem) {
    setOpen(false);

    if (!item.isRead) {
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? { ...entry, isRead: true } : entry
        )
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));

      try {
        await fetch(`/api/notifications/${item.id}/read`, {
          method: 'PATCH',
          keepalive: true,
        });
      } catch {
        // Optimistic update remains smooth during navigation.
      }
    }

    const targetHref =
      item.type === 'BACKUP_FAILED' ? '/pengaturan' : '/disposisi';
    router.push(targetHref);
  }

  async function handleMarkAllRead() {
    if (isMarkingAll || unreadCount === 0) {
      return;
    }

    setIsMarkingAll(true);
    try {
      const response = await fetch('/api/notifications/read-all', {
        method: 'POST',
      });
      if (response.ok) {
        setItems((prev) => prev.map((entry) => ({ ...entry, isRead: true })));
        setUnreadCount(0);
      }
    } catch {
      // Ignore transient network failure.
    } finally {
      setIsMarkingAll(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={handleToggle}
        aria-label="Notifikasi"
        aria-expanded={open}
        className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a]"
      >
        <Bell className="h-4.5 w-4.5" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#ef4444] ring-2 ring-white"
            aria-label={`${unreadCount} notifikasi belum dibaca`}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Panel notifikasi"
          className="absolute right-0 z-40 mt-2 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#e2e8f0] bg-white shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#e2e8f0] px-4 py-3">
            <div className="flex items-center gap-2">
              <p className="text-sm font-bold text-[#0f172a]">Notifikasi</p>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                  {unreadCount} baru
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={isMarkingAll}
                className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#4f46e5] transition-colors hover:bg-[#eef2ff] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isMarkingAll ? (
                  <Loader2
                    className="h-3 w-3 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>Tandai semua dibaca</span>
              </button>
            )}
          </div>

          <div className="max-h-[360px] overflow-y-auto">
            {isLoading ? (
              <div className="space-y-2.5 p-4">
                {Array.from({ length: 3 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-14 w-full animate-pulse rounded-xl bg-[#f8fafc]"
                  />
                ))}
              </div>
            ) : errorMessage ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center">
                <AlertCircle
                  className="h-5 w-5 text-rose-500"
                  aria-hidden="true"
                />
                <p className="text-xs font-medium text-rose-700">
                  {errorMessage}
                </p>
                <button
                  type="button"
                  onClick={() => void fetchNotifications(true)}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
                >
                  <RotateCw className="h-3 w-3" aria-hidden="true" />
                  <span>Coba lagi</span>
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center">
                <div className="mx-auto mb-2.5 flex h-10 w-10 items-center justify-center rounded-xl bg-[#f1f5f9] text-[#64748b]">
                  <Bell className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <p className="text-xs font-bold text-[#0f172a]">
                  Belum ada notifikasi
                </p>
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Pemberitahuan disposisi atau backup sistem akan tampil di sini.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#e2e8f0]">
                {items.map((item) => {
                  const isBackupAlert = item.type === 'BACKUP_FAILED';
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => void handleNotificationClick(item)}
                        className={`flex w-full cursor-pointer items-start gap-3 px-4 py-3 text-left transition-colors ${
                          !item.isRead
                            ? 'bg-[#fffcfc] hover:bg-[#f8fafc]'
                            : 'bg-white hover:bg-[#f8fafc]'
                        }`}
                      >
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                            isBackupAlert
                              ? 'bg-rose-50 text-rose-600'
                              : 'bg-[#eef2ff] text-[#4f46e5]'
                          }`}
                        >
                          {isBackupAlert ? (
                            <AlertTriangle
                              className="h-4 w-4"
                              aria-hidden="true"
                            />
                          ) : (
                            <Send className="h-4 w-4" aria-hidden="true" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              className={`line-clamp-1 text-xs ${
                                !item.isRead
                                  ? 'font-bold text-[#0f172a]'
                                  : 'font-semibold text-[#334155]'
                              }`}
                            >
                              {item.title}
                            </p>
                            {!item.isRead && (
                              <span
                                className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#ef4444]"
                                aria-label="Belum dibaca"
                              />
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-[#475569]">
                            {item.body}
                          </p>
                          <p
                            suppressHydrationWarning
                            className="mt-1 text-[10px] font-medium text-[#94a3b8]"
                          >
                            {formatRelativeTimeId(item.createdAt)}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
