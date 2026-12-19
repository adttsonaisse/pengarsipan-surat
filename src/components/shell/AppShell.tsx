'use client';

import type { ReactNode } from 'react';
import type { SessionUser } from '@/lib/auth/session';
import { UploadModal } from '@/components/upload/UploadModal';
import { UploadModalProvider } from '@/components/upload/UploadModalContext';
import { Header } from './Header';
import { Sidebar } from './Sidebar';

export function AppShell({
  user,
  maxUploadSizeMb = 25,
  unreadDispositionCount = 0,
  unreadNotificationCount = 0,
  children,
}: {
  user: SessionUser;
  maxUploadSizeMb?: number;
  unreadDispositionCount?: number;
  unreadNotificationCount?: number;
  children: ReactNode;
}) {
  return (
    <UploadModalProvider maxUploadSizeMb={maxUploadSizeMb}>
      <div className="flex min-h-screen bg-[#f8fafc] text-[#0f172a]">
        <Sidebar
          user={user}
          unreadDispositionCount={unreadDispositionCount}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <Header
            user={user}
            unreadNotificationCount={unreadNotificationCount}
          />
          <main className="flex-1 p-6">{children}</main>
        </div>
      </div>
      <UploadModal />
    </UploadModalProvider>
  );
}
