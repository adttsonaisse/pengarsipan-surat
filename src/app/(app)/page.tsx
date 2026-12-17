import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CalendarDays, FolderOpen, Mail, UploadCloud } from 'lucide-react';
import { getSessionUser } from '@/lib/auth/session';

function getGreetingPrefix(hour: number): string {
  if (hour >= 4 && hour < 11) {
    return 'Selamat pagi';
  }
  if (hour >= 11 && hour < 15) {
    return 'Selamat siang';
  }
  if (hour >= 15 && hour < 18) {
    return 'Selamat sore';
  }
  return 'Selamat malam';
}

function getJakartaHour(date: Date): number {
  const formatted = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    hour12: false,
    timeZone: 'Asia/Jakarta',
  }).format(date);
  const parsed = Number(formatted);
  return Number.isFinite(parsed) ? parsed % 24 : 9;
}

function extractFirstName(fullName: string): string {
  const prefixes = new Set(['drs.', 'dr.', 'ir.', 'h.', 'hj.', 'prof.']);
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const nonPrefix = words.find((w) => !prefixes.has(w.toLowerCase()));
  return nonPrefix ?? words[0] ?? 'Pengguna';
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="h-16 w-80 animate-pulse rounded-xl bg-white" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {Array.from({ length: 3 }).map((_, idx) => (
          <div
            key={idx}
            className="h-28 animate-pulse rounded-2xl border border-[#e2e8f0] bg-white"
          />
        ))}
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
  const greeting = getGreetingPrefix(getJakartaHour(now));
  const firstName = extractFirstName(user.fullName);
  const todayLabel = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Asia/Jakarta',
  }).format(now);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            {greeting}, {firstName}
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">{todayLabel}</p>
        </div>
        <span className="inline-flex items-center rounded-full border border-[#e2e8f0] bg-white px-3 py-1 text-xs font-semibold text-[#475569]">
          {user.jobTitle}
        </span>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Total Arsip
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            0
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            Belum ada surat tercatat
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Surat Bulan Ini
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            0
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            Periode bulan berjalan
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Dokumen Lain
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            0
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            Dokumen internal &amp; non-surat
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-[#e2e8f0] bg-white p-6">
        <div className="flex items-start gap-4">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
            <UploadCloud className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-base font-bold text-[#0f172a]">
              Ringkasan Arsip &amp; Unggah Cepat
            </h2>
            <p className="mt-1 text-sm leading-relaxed text-[#64748b]">
              Gunakan tombol <span className="font-semibold text-[#0f172a]">Upload</span> di kanan atas untuk mengunggah file PDF/JPG dengan kompresi otomatis, atau tekan{' '}
              <kbd className="rounded border border-[#e2e8f0] bg-[#f8fafc] px-1.5 py-0.5 text-xs font-semibold text-[#475569]">
                Ctrl K
              </kbd>{' '}
              untuk pencarian cepat lintas arsip.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardContent />
    </Suspense>
  );
}
