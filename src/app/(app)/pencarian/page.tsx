import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { listLetterCategories } from '@/lib/archive/categories';
import { listDocumentTypes } from '@/lib/archive/document-types';
import {
  DEFAULT_SEARCH_PAGE_SIZE,
  parseSearchQueryParams,
  searchArchives,
  type NormalizedSearchParams,
} from '@/lib/archive/search';
import { getSessionUser } from '@/lib/auth/session';
import {
  PencarianClient,
  type PencarianFilters,
} from '@/components/search/PencarianClient';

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

function resolveInitialSearchParams(
  rawSearchParams: Record<string, string | string[] | undefined>
): NormalizedSearchParams {
  const fallback: NormalizedSearchParams = {
    kind: 'ALL',
    sort: 'newest',
    page: 1,
    pageSize: DEFAULT_SEARCH_PAGE_SIZE,
  };

  try {
    const parsed = parseSearchQueryParams(toUrlSearchParams(rawSearchParams));
    return {
      ...parsed,
      pageSize: DEFAULT_SEARCH_PAGE_SIZE,
    };
  } catch {
    return fallback;
  }
}

function PencarianSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-36 animate-pulse rounded-lg bg-[#e2e8f0]" />
          <div className="h-4 w-80 animate-pulse rounded-lg bg-[#f1f5f9]" />
        </div>
        <div className="flex gap-2.5">
          <div className="h-10 w-36 animate-pulse rounded-xl bg-[#e2e8f0]" />
          <div className="h-10 w-28 animate-pulse rounded-xl bg-[#e2e8f0]" />
        </div>
      </div>

      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="h-11 w-full animate-pulse rounded-xl bg-[#f1f5f9]" />
        <div className="mt-4 flex flex-wrap gap-2.5">
          <div className="h-9 w-72 animate-pulse rounded-xl bg-[#f1f5f9]" />
          <div className="h-9 w-44 animate-pulse rounded-xl bg-[#f1f5f9]" />
          <div className="h-9 w-56 animate-pulse rounded-xl bg-[#f1f5f9]" />
        </div>
        <div className="mt-5 space-y-3">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="h-14 w-full animate-pulse rounded-xl bg-[#f8fafc]"
            />
          ))}
        </div>
      </div>
    </div>
  );
}

async function PencarianContent({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?reason=expired');
  }

  const resolvedParams = await searchParams;
  const initialParams = resolveInitialSearchParams(resolvedParams);

  const [categories, documentTypes, searchData] = await Promise.all([
    listLetterCategories(),
    listDocumentTypes(),
    searchArchives(initialParams),
  ]);

  const clientFilters: PencarianFilters = {
    q: initialParams.q ?? '',
    kind: initialParams.kind,
    categoryOrTypeId: initialParams.categoryOrTypeId ?? '',
    dateFrom: initialParams.dateFrom ?? '',
    dateTo: initialParams.dateTo ?? '',
    sort: initialParams.sort,
    page: searchData.page,
  };

  return (
    <PencarianClient
      userRole={user.role}
      initialCategories={categories}
      initialDocumentTypes={documentTypes}
      initialSearchData={searchData}
      initialFilters={clientFilters}
    />
  );
}

export default function PencarianPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<PencarianSkeleton />}>
      <PencarianContent searchParams={searchParams} />
    </Suspense>
  );
}
