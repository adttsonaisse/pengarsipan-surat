import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { listLetterCategories } from '@/lib/archive/categories';
import {
  DEFAULT_LETTER_PAGE_SIZE,
  listLetters,
  parseLetterFilterParams,
  type LetterFilterInput,
} from '@/lib/archive/letters';
import { getSessionUser } from '@/lib/auth/session';
import {
  ArsipSuratClient,
  type ArsipSuratFilters,
} from '@/components/archive/ArsipSuratClient';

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
): LetterFilterInput {
  const fallback: LetterFilterInput = {
    letterType: 'MASUK',
    page: 1,
    pageSize: DEFAULT_LETTER_PAGE_SIZE,
  };

  try {
    const parsed = parseLetterFilterParams(toUrlSearchParams(rawSearchParams));
    return {
      ...parsed,
      pageSize: DEFAULT_LETTER_PAGE_SIZE,
    };
  } catch {
    return fallback;
  }
}

function ArsipSuratSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-40 animate-pulse rounded-lg bg-[#e2e8f0]" />
          <div className="h-4 w-72 animate-pulse rounded-lg bg-[#f1f5f9]" />
        </div>
        <div className="flex gap-2.5">
          <div className="h-10 w-32 animate-pulse rounded-xl bg-[#e2e8f0]" />
          <div className="h-10 w-36 animate-pulse rounded-xl bg-[#e2e8f0]" />
        </div>
      </div>

      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-4">
          <div className="h-10 w-64 animate-pulse rounded-xl bg-[#f1f5f9]" />
          <div className="flex gap-2.5">
            <div className="h-9 w-56 animate-pulse rounded-xl bg-[#f1f5f9]" />
            <div className="h-9 w-40 animate-pulse rounded-xl bg-[#f1f5f9]" />
            <div className="h-9 w-52 animate-pulse rounded-xl bg-[#f1f5f9]" />
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {Array.from({ length: 7 }).map((_, idx) => (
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

async function ArsipSuratContent({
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

  const [categories, listData] = await Promise.all([
    listLetterCategories(),
    listLetters(initialFilter),
  ]);

  const clientFilters: ArsipSuratFilters = {
    letterType: initialFilter.letterType,
    q: initialFilter.q ?? '',
    categoryId: initialFilter.categoryId ?? '',
    dateFrom: initialFilter.dateFrom ?? '',
    dateTo: initialFilter.dateTo ?? '',
    page: listData.page,
  };

  return (
    <ArsipSuratClient
      userRole={user.role}
      initialCategories={categories}
      initialListData={listData}
      initialFilters={clientFilters}
    />
  );
}

export default function ArsipSuratPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<ArsipSuratSkeleton />}>
      <ArsipSuratContent searchParams={searchParams} />
    </Suspense>
  );
}
