'use client';

import { useEffect, useRef, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Briefcase,
  CalendarClock,
  FileArchive,
  FolderOpen,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Package,
  Search,
  Send,
  Settings,
} from 'lucide-react';
import type { SessionUser } from '@/lib/auth/session';
import { QuotaWidget } from './QuotaWidget';

type NavItem = {
  label: string;
  href: string;
  icon: ComponentType<{ className?: string }>;
  badgeCount?: number;
};

type LockedItem = {
  label: string;
  description?: string;
  icon: ComponentType<{ className?: string }>;
};

const LOCKED_MODULES: ReadonlyArray<LockedItem> = [
  {
    label: 'Administrasi',
    description: 'Agenda, jadwal & usulan rapat',
    icon: CalendarClock,
  },
  {
    label: 'Manajemen Proyek',
    icon: Briefcase,
  },
  {
    label: 'Inventaris',
    icon: Package,
  },
];

const HONORIFIC_PREFIXES = new Set([
  'drs.',
  'dr.',
  'ir.',
  'h.',
  'hj.',
  'prof.',
]);

function getUserInitials(fullName: string): string {
  const words = fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) {
    return 'U';
  }

  const substantive = words.filter(
    (word) => !HONORIFIC_PREFIXES.has(word.toLowerCase())
  );
  const source = substantive.length >= 2 ? substantive : words;

  if (source.length === 1) {
    return source[0].slice(0, 2).toUpperCase();
  }

  return `${source[0][0] ?? ''}${source[1][0] ?? ''}`.toUpperCase();
}

export function Sidebar({
  user,
  unreadDispositionCount = 0,
}: {
  user: SessionUser;
  unreadDispositionCount?: number;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const [syncedServerUnread, setSyncedServerUnread] = useState(
    unreadDispositionCount
  );
  const [liveUnreadCount, setLiveUnreadCount] = useState(
    unreadDispositionCount
  );

  if (syncedServerUnread !== unreadDispositionCount) {
    setSyncedServerUnread(unreadDispositionCount);
    setLiveUnreadCount(unreadDispositionCount);
  }

  const refreshAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    async function refreshUnreadBadge() {
      refreshAbortRef.current?.abort();
      const controller = new AbortController();
      refreshAbortRef.current = controller;

      try {
        const response = await fetch(
          '/api/dispositions?status=BELUM_DIBACA&limit=1',
          {
            method: 'GET',
            cache: 'no-store',
            signal: controller.signal,
          }
        );
        if (!response.ok || controller.signal.aborted) {
          return;
        }
        const payload = (await response.json().catch(() => null)) as {
          counts?: { belumDibaca?: number };
        } | null;
        if (typeof payload?.counts?.belumDibaca === 'number') {
          setLiveUnreadCount(payload.counts.belumDibaca);
        }
      } catch {
        // Ignore abort or transient refresh failures.
      }
    }

    function handleDispositionsRefresh() {
      void refreshUnreadBadge();
    }

    window.addEventListener(
      'earsip:dispositions-refresh',
      handleDispositionsRefresh
    );
    return () => {
      refreshAbortRef.current?.abort();
      window.removeEventListener(
        'earsip:dispositions-refresh',
        handleDispositionsRefresh
      );
    };
  }, []);

  const navItems: NavItem[] = [
    { label: 'Dashboard', href: '/', icon: LayoutDashboard },
    { label: 'Arsip Surat', href: '/arsip-surat', icon: Mail },
    { label: 'Dokumen Lain', href: '/dokumen-lain', icon: FolderOpen },
    { label: 'Pencarian', href: '/pencarian', icon: Search },
    {
      label: 'Disposisi',
      href: '/disposisi',
      icon: Send,
      badgeCount: liveUnreadCount > 0 ? liveUnreadCount : undefined,
    },
  ];

  if (user.role === 'ADMIN') {
    navItems.push({
      label: 'Pengaturan',
      href: '/pengaturan',
      icon: Settings,
    });
  }

  async function handleLogout() {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Proceed to login even on transient logout request failure.
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  return (
    <aside className="sticky top-0 flex h-screen w-[248px] shrink-0 flex-col border-r border-[#e2e8f0] bg-white">
      <div className="flex h-[76px] shrink-0 items-center gap-3 border-b border-[#e2e8f0] px-5">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4f46e5] text-white shadow-xs">
          <FileArchive className="h-4.5 w-4.5" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold tracking-tight text-[#0f172a]">
            e-Arsip
          </p>
          <p className="truncate text-[11px] font-medium text-[#64748b]">
            Pengarsipan Surat
          </p>
        </div>
      </div>

      <div className="flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <nav aria-label="Menu Utama">
          <p className="mb-2 px-3 text-[11px] font-semibold tracking-wider text-[#94a3b8] uppercase">
            Menu Utama
          </p>
          <ul className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.href === '/'
                  ? pathname === '/'
                  : pathname === item.href ||
                    pathname.startsWith(`${item.href}/`);

              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${
                      isActive
                        ? 'bg-[#eef2ff] font-semibold text-[#4338ca]'
                        : 'font-medium text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isActive ? 'text-[#4f46e5]' : 'text-[#64748b]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>

                    <span className="ml-auto flex items-center gap-2">
                      {item.badgeCount !== undefined && item.badgeCount > 0 && (
                        <span className="inline-flex min-w-[20px] items-center justify-center rounded-full bg-[#ef4444] px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white">
                          {item.badgeCount > 99 ? '99+' : item.badgeCount}
                        </span>
                      )}
                      {isActive && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#4f46e5]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div>
          <div className="mb-2 flex items-center justify-between px-3">
            <p className="text-[11px] font-semibold tracking-wider text-[#94a3b8] uppercase">
              Modul lain
            </p>
            <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[10px] font-semibold text-[#64748b]">
              Segera hadir
            </span>
          </div>
          <ul className="space-y-1">
            {LOCKED_MODULES.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.label}>
                  <div
                    aria-disabled="true"
                    title="Modul ini segera hadir"
                    className="flex cursor-not-allowed items-start gap-3 rounded-xl px-3 py-2 text-[#64748b] opacity-65 select-none"
                  >
                    <Icon
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#94a3b8]"
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-[#64748b]">
                        {item.label}
                      </p>
                      {item.description && (
                        <p className="mt-0.5 text-[11px] leading-snug text-[#94a3b8]">
                          {item.description}
                        </p>
                      )}
                    </div>
                    <Lock
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#94a3b8]"
                      aria-hidden="true"
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      <div className="mt-auto space-y-2.5 border-t border-[#e2e8f0] p-3">
        <QuotaWidget />

        <div className="rounded-xl border border-[#e2e8f0] bg-white p-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#eef2ff] text-xs font-bold text-[#4338ca]">
              {getUserInitials(user.fullName)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[#0f172a]">
                {user.fullName}
              </p>
              <p className="truncate text-[11px] text-[#64748b]">
                {user.jobTitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="mt-2.5 inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-3 py-1.5 text-xs font-semibold text-[#475569] transition-colors hover:border-[#cbd5e1] hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isLoggingOut ? 'Keluar...' : 'Logout'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
