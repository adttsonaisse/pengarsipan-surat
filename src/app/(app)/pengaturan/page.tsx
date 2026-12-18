import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import type { StorageDriver } from '@/db/schema';
import {
  listDepartments,
  listUsers,
} from '@/lib/admin/users-departments';
import { getSessionUser } from '@/lib/auth/session';
import { listBackupJobs } from '@/lib/backup/engine';
import {
  getSystemSettings,
  type SystemSettingsDto,
} from '@/lib/settings/service';
import { getStorageProvider } from '@/lib/storage';
import type { StorageQuotaDto } from '@/components/settings/GoogleDriveCard';
import {
  PengaturanClient,
  type PengaturanTab,
} from '@/components/settings/PengaturanClient';

function pickSingleParam(
  raw: string | string[] | undefined
): string | undefined {
  if (typeof raw === 'string') {
    return raw;
  }
  if (Array.isArray(raw) && typeof raw[0] === 'string') {
    return raw[0];
  }
  return undefined;
}

function resolveGdriveFeedback(
  raw: string | string[] | undefined
): 'connected' | 'error' | null {
  const value = pickSingleParam(raw);
  if (value === 'connected' || value === 'error') {
    return value;
  }
  return null;
}

function resolveInitialTab(
  raw: string | string[] | undefined
): PengaturanTab {
  const value = pickSingleParam(raw);
  if (value === 'users' || value === 'pengguna') {
    return 'users';
  }
  return 'system';
}

async function loadInitialQuota(
  settings: SystemSettingsDto
): Promise<StorageQuotaDto> {
  let storageDriver: StorageDriver = 'LOCAL';

  try {
    const provider = getStorageProvider();
    storageDriver = provider.driver;
    const quota = await provider.getQuota();
    return {
      ...quota,
      unavailable: false,
      storageDriver,
    };
  } catch {
    const usedBytes = settings.gdriveQuotaUsedBytes ?? 0;
    const totalBytes = settings.gdriveQuotaTotalBytes ?? 0;
    const percent =
      totalBytes > 0
        ? Math.min(100, Math.round((usedBytes / totalBytes) * 10000) / 100)
        : 0;

    return {
      connected: false,
      unavailable: true,
      accountEmail: settings.gdriveAccountEmail,
      rootFolder: settings.gdriveRootFolder || '/e-Arsip',
      usedBytes,
      totalBytes,
      percent,
      lastSyncedAt: settings.gdriveLastSyncedAt,
      storageDriver,
    };
  }
}

function PengaturanSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-40 animate-pulse rounded-lg bg-[#e2e8f0]" />
          <div className="h-4 w-96 animate-pulse rounded-lg bg-[#f1f5f9]" />
        </div>
        <div className="h-10 w-40 animate-pulse rounded-xl bg-[#e2e8f0]" />
      </div>

      <div className="h-11 w-80 animate-pulse rounded-2xl bg-white ring-1 ring-[#e2e8f0]" />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="h-64 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white lg:col-span-5" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white lg:col-span-7" />
      </div>

      <div className="h-52 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
      <div className="h-96 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
    </div>
  );
}

async function PengaturanContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?reason=expired');
  }
  if (user.role !== 'ADMIN') {
    redirect('/');
  }

  const resolvedParams = await searchParams;
  const initialGdriveFeedback = resolveGdriveFeedback(resolvedParams.gdrive);
  const initialTab = resolveInitialTab(resolvedParams.tab);

  const initialSettings = await getSystemSettings();
  const [initialQuota, initialBackups, initialUsers, initialDepartments] =
    await Promise.all([
      loadInitialQuota(initialSettings),
      listBackupJobs({ limit: 10 }),
      listUsers(),
      listDepartments(),
    ]);

  return (
    <PengaturanClient
      currentUserId={user.id}
      initialTab={initialTab}
      initialGdriveFeedback={initialGdriveFeedback}
      initialSettings={initialSettings}
      initialQuota={initialQuota}
      initialBackups={initialBackups}
      initialUsers={initialUsers}
      initialDepartments={initialDepartments}
    />
  );
}

export default function PengaturanPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<PengaturanSkeleton />}>
      <PengaturanContent searchParams={searchParams} />
    </Suspense>
  );
}
