import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { listLetterCategories } from '@/lib/archive/categories';
import {
  extractFirstName,
  formatIndonesianFullDate,
  getDashboardSummary,
  getIndonesianGreeting,
  getJakartaHour,
} from '@/lib/archive/dashboard';
import { getSessionUser } from '@/lib/auth/session';
import { DashboardClient } from '@/components/dashboard/DashboardClient';

function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-64 animate-pulse rounded-lg bg-[#e2e8f0]" />
          <div className="h-4 w-48 animate-pulse rounded-lg bg-[#f1f5f9]" />
        </div>
        <div className="h-7 w-32 animate-pulse rounded-full bg-[#e2e8f0]" />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white"
          />
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <div className="h-56 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
          <div className="h-72 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
        </div>
        <div className="lg:col-span-4">
          <div className="h-72 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white" />
        </div>
      </div>
    </div>
  );
}

async function DashboardContent() {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login?reason=expired');
  }

  const now = new Date();
  const greeting = getIndonesianGreeting(getJakartaHour(now));
  const firstName = extractFirstName(user.fullName);
  const todayLabel = formatIndonesianFullDate(now);

  const [summary, categories] = await Promise.all([
    getDashboardSummary(user, now),
    listLetterCategories(),
  ]);

  return (
    <DashboardClient
      userRole={user.role}
      jobTitle={user.jobTitle}
      greeting={greeting}
      firstName={firstName}
      todayLabel={todayLabel}
      initialSummary={summary}
      initialCategories={categories}
    />
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
