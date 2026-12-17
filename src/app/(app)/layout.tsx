import { Suspense, type ReactNode } from 'react';
import { redirect } from 'next/navigation';
import { and, count, eq, inArray } from 'drizzle-orm';
import { db } from '@/db';
import {
  dispositionRecipients,
  notifications,
  systemSettings,
} from '@/db/schema';
import { getSessionUser, type SessionUser } from '@/lib/auth/session';
import { AppShell } from '@/components/shell/AppShell';

type ShellMetadata = {
  maxUploadSizeMb: number;
  unreadDispositionCount: number;
  unreadNotificationCount: number;
};

const DEFAULT_SHELL_METADATA: ShellMetadata = {
  maxUploadSizeMb: 25,
  unreadDispositionCount: 0,
  unreadNotificationCount: 0,
};

async function loadShellMetadata(user: SessionUser): Promise<ShellMetadata> {
  try {
    const [settingsRow] = await db
      .select({ maxUploadSizeMb: systemSettings.maxUploadSizeMb })
      .from(systemSettings)
      .where(eq(systemSettings.id, 'default'))
      .limit(1);

    const maxUploadSizeMb =
      settingsRow?.maxUploadSizeMb && settingsRow.maxUploadSizeMb > 0
        ? settingsRow.maxUploadSizeMb
        : DEFAULT_SHELL_METADATA.maxUploadSizeMb;

    let unreadDispositionCount = 0;
    if (user.role !== 'BAGIAN' || user.departmentId) {
      const dispositionFilter =
        user.role === 'BAGIAN' && user.departmentId
          ? and(
              inArray(dispositionRecipients.status, [
                'BELUM_DIBACA',
                'DIPROSES',
              ]),
              eq(dispositionRecipients.departmentId, user.departmentId)
            )
          : inArray(dispositionRecipients.status, ['BELUM_DIBACA', 'DIPROSES']);

      const [dispRow] = await db
        .select({ value: count() })
        .from(dispositionRecipients)
        .where(dispositionFilter);
      unreadDispositionCount = Number(dispRow?.value ?? 0);
    }

    const [notifRow] = await db
      .select({ value: count() })
      .from(notifications)
      .where(
        and(eq(notifications.userId, user.id), eq(notifications.isRead, false))
      );

    return {
      maxUploadSizeMb,
      unreadDispositionCount,
      unreadNotificationCount: Number(notifRow?.value ?? 0),
    };
  } catch {
    return DEFAULT_SHELL_METADATA;
  }
}

function AppShellSkeleton() {
  return (
    <div className="flex min-h-screen bg-[#f8fafc]">
      <aside className="hidden w-[248px] shrink-0 flex-col border-r border-[#e2e8f0] bg-white p-4 md:flex">
        <div className="mb-6 flex items-center gap-3 px-1">
          <div className="h-9 w-9 animate-pulse rounded-xl bg-[#e2e8f0]" />
          <div className="space-y-1.5">
            <div className="h-4 w-20 animate-pulse rounded bg-[#e2e8f0]" />
            <div className="h-3 w-28 animate-pulse rounded bg-[#f1f5f9]" />
          </div>
        </div>
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-9 w-full animate-pulse rounded-xl bg-[#f1f5f9]"
            />
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-[76px] items-center justify-between border-b border-[#e2e8f0] bg-white px-6">
          <div className="h-10 w-80 animate-pulse rounded-xl bg-[#f1f5f9]" />
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 animate-pulse rounded-xl bg-[#f1f5f9]" />
            <div className="h-10 w-24 animate-pulse rounded-xl bg-[#e2e8f0]" />
          </div>
        </div>
        <main className="flex-1 p-6">
          <div className="h-40 w-full animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
        </main>
      </div>
    </div>
  );
}

async function AuthenticatedShell({ children }: { children: ReactNode }) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?reason=expired');
  }

  const meta = await loadShellMetadata(user);

  return (
    <AppShell
      user={user}
      maxUploadSizeMb={meta.maxUploadSizeMb}
      unreadDispositionCount={meta.unreadDispositionCount}
      unreadNotificationCount={meta.unreadNotificationCount}
    >
      {children}
    </AppShell>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<AppShellSkeleton />}>
      <AuthenticatedShell>{children}</AuthenticatedShell>
    </Suspense>
  );
}
