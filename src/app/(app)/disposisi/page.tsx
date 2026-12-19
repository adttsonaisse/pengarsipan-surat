import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import {
  DEFAULT_DISPOSITION_PAGE_SIZE,
  listDispositions,
  parseDispositionFilterParams,
  type DispositionStatusFilter,
} from '@/lib/dispositions/service';
import {
  DisposisiClient,
  type DisposisiFilters,
} from '@/components/dispositions/DisposisiClient';

function toUrlSearchParams(
  raw: Record<string, string | string[] | undefined>
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (Array.isArray(value) && typeof value[0] === 'string') {
      params.set(key, value[0]);
    }
  }
  return params;
}

function resolveInitialFilter(
  rawSearchParams: Record<string, string | string[] | undefined>
): { status: DispositionStatusFilter; q?: string; offset: number; limit: number } {
  const fallback = {
    status: 'ALL' as DispositionStatusFilter,
    offset: 0,
    limit: DEFAULT_DISPOSITION_PAGE_SIZE,
  };

  try {
    const parsed = parseDispositionFilterParams(
      toUrlSearchParams(rawSearchParams)
    );
    return {
      status: parsed.status,
      q: parsed.q,
      offset: 0,
      limit: DEFAULT_DISPOSITION_PAGE_SIZE,
    };
  } catch {
    return fallback;
  }
}

function DisposisiSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="space-y-2">
        <div className="h-7 w-32 animate-pulse rounded-lg bg-[#e2e8f0]" />
        <div className="h-4 w-80 animate-pulse rounded-lg bg-[#f1f5f9]" />
      </div>

      <div className="h-12 w-full animate-pulse rounded-2xl bg-[#eef2ff]/60" />

      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-4">
          <div className="h-10 w-80 animate-pulse rounded-xl bg-[#f1f5f9]" />
          <div className="h-10 w-72 animate-pulse rounded-xl bg-[#f1f5f9]" />
        </div>
        <div className="mt-4 space-y-3">
          {Array.from({ length: 7 }).map((_, idx) => (
            <div
              key={idx}
              className="h-16 w-full animate-pulse rounded-xl bg-[#f8fafc]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

async function DisposisiContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?reason=expired');
  }

  const resolvedParams = await searchParams;
  const initialFilter = resolveInitialFilter(resolvedParams);
  const initialData = await listDispositions(initialFilter, user);

  const clientFilters: DisposisiFilters = {
    status: initialFilter.status,
    q: initialFilter.q ?? '',
  };

  return (
    <DisposisiClient
      userRole={user.role}
      initialData={initialData}
      initialFilters={clientFilters}
    />
  );
}

export default function DisposisiPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DisposisiSkeleton />}>
      <DisposisiContent searchParams={searchParams} />
    </Suspense>
  );
}
