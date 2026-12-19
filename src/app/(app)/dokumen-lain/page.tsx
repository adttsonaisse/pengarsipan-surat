import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { listDocumentTypes } from '@/lib/archive/document-types';
import {
  DEFAULT_OTHER_DOC_PAGE_SIZE,
  listOtherDocuments,
  parseOtherDocumentFilterParams,
  type OtherDocumentFilterInput,
} from '@/lib/archive/other-documents';
import { getSessionUser } from '@/lib/auth/session';
import {
  DokumenLainClient,
  type DokumenLainFilters,
} from '@/components/archive/DokumenLainClient';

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
): OtherDocumentFilterInput {
  const fallback: OtherDocumentFilterInput = {
    page: 1,
    pageSize: DEFAULT_OTHER_DOC_PAGE_SIZE,
  };

  try {
    const parsed = parseOtherDocumentFilterParams(
      toUrlSearchParams(rawSearchParams)
    );
    return {
      ...parsed,
      pageSize: DEFAULT_OTHER_DOC_PAGE_SIZE,
    };
  } catch {
    return fallback;
  }
}

function DokumenLainSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-44 animate-pulse rounded-lg bg-[#e2e8f0]" />
          <div className="h-4 w-80 animate-pulse rounded-lg bg-[#f1f5f9]" />
        </div>
        <div className="flex gap-2.5">
          <div className="h-10 w-36 animate-pulse rounded-xl bg-[#e2e8f0]" />
          <div className="h-10 w-40 animate-pulse rounded-xl bg-[#e2e8f0]" />
        </div>
      </div>

      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] pb-4">
          <div className="flex flex-wrap gap-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="h-8 w-24 animate-pulse rounded-full bg-[#f1f5f9]"
              />
            ))}
          </div>
          <div className="h-9 w-64 animate-pulse rounded-xl bg-[#f1f5f9]" />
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

async function DokumenLainContent({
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

  const [documentTypes, listData] = await Promise.all([
    listDocumentTypes(),
    listOtherDocuments(initialFilter),
  ]);

  const clientFilters: DokumenLainFilters = {
    q: initialFilter.q ?? '',
    documentTypeId: initialFilter.documentTypeId ?? '',
    page: listData.page,
  };

  return (
    <DokumenLainClient
      userRole={user.role}
      initialDocumentTypes={documentTypes}
      initialListData={listData}
      initialFilters={clientFilters}
    />
  );
}

export default function DokumenLainPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <Suspense fallback={<DokumenLainSkeleton />}>
      <DokumenLainContent searchParams={searchParams} />
    </Suspense>
  );
}
