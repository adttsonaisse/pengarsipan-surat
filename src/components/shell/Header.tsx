'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, Search, Upload } from 'lucide-react';
import { canAccess } from '@/lib/auth/permissions';
import type { SessionUser } from '@/lib/auth/session';
import { useUploadModal } from '@/components/upload/UploadModalContext';

export function Header({
  user,
  unreadNotificationCount = 0,
}: {
  user: SessionUser;
  unreadNotificationCount?: number;
}) {
  const router = useRouter();
  const { openUploadModal } = useUploadModal();

  const [query, setQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const canUpload = canAccess(user.role, 'upload:write');

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      } else if (event.key === 'Escape' && notifOpen) {
        setNotifOpen(false);
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [notifOpen]);

  useEffect(() => {
    if (!notifOpen) {
      return;
    }

    function handleClickOutside(event: MouseEvent) {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(event.target as Node)
      ) {
        setNotifOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [notifOpen]);

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = query.trim();
    router.push(
      trimmed ? `/pencarian?q=${encodeURIComponent(trimmed)}` : '/pencarian'
    );
  }

  return (
    <header className="sticky top-0 z-30 flex h-[76px] shrink-0 items-center justify-between gap-4 border-b border-[#e2e8f0] bg-white px-6">
      <form
        onSubmit={handleSearchSubmit}
        role="search"
        className="relative w-full max-w-md"
      >
        <Search
          className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
          aria-hidden="true"
        />
        <input
          ref={searchInputRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari judul surat atau dokumen..."
          aria-label="Cari judul surat atau dokumen"
          className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2.5 pr-16 pl-10 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
        />
        <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md border border-[#e2e8f0] bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-[#64748b] shadow-2xs">
          Ctrl K
        </kbd>
      </form>

      <div className="flex items-center gap-3">
        <div ref={notifContainerRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((prev) => !prev)}
            aria-label="Notifikasi"
            aria-expanded={notifOpen}
            className="relative flex h-10 w-10 cursor-pointer items-center justify-center rounded-xl border border-[#e2e8f0] bg-white text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a]"
          >
            <Bell className="h-4.5 w-4.5" aria-hidden="true" />
            {unreadNotificationCount > 0 && (
              <span
                className="absolute top-2 right-2 h-2 w-2 rounded-full bg-[#ef4444] ring-2 ring-white"
                aria-label={`${unreadNotificationCount} notifikasi belum dibaca`}
              />
            )}
          </button>

          {notifOpen && (
            <div
              role="dialog"
              aria-label="Panel notifikasi"
              className="absolute right-0 mt-2 w-80 rounded-2xl border border-[#e2e8f0] bg-white p-4 shadow-lg"
            >
              <div className="flex items-center justify-between border-b border-[#e2e8f0] pb-2.5">
                <p className="text-sm font-bold text-[#0f172a]">Notifikasi</p>
                {unreadNotificationCount > 0 && (
                  <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                    {unreadNotificationCount} baru
                  </span>
                )}
              </div>
              <div className="py-6 text-center">
                <p className="text-xs font-medium text-[#64748b]">
                  {unreadNotificationCount > 0
                    ? `Anda memiliki ${unreadNotificationCount} notifikasi belum dibaca.`
                    : 'Belum ada notifikasi baru saat ini.'}
                </p>
              </div>
            </div>
          )}
        </div>

        {canUpload && (
          <button
            type="button"
            onClick={openUploadModal}
            className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Upload</span>
          </button>
        )}
      </div>
    </header>
  );
}
