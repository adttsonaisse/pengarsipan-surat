'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  HardDrive,
  Inbox,
  Mail,
  Send,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type { LetterCategoryItem } from '@/lib/archive/categories';
import type { DashboardSummary, LetterSummary } from '@/lib/archive/dashboard';
import type { LetterDetail } from '@/lib/archive/letters';
import { canAccess } from '@/lib/auth/permissions';
import type { CreatedLetterCategory } from '@/components/archive/AddCategoryModal';
import { LetterDetailDrawer } from '@/components/archive/LetterDetailDrawer';
import { LetterFormDrawer } from '@/components/archive/LetterFormDrawer';
import {
  formatRecordedAtId,
  getFileFormatLabel,
} from '@/components/archive/letter-formatters';

export type DashboardClientProps = {
  userRole: UserRole;
  jobTitle: string;
  greeting: string;
  firstName: string;
  todayLabel: string;
  initialSummary: DashboardSummary;
  initialCategories: LetterCategoryItem[];
};

type ToastBanner = {
  type: 'success' | 'error';
  message: string;
};

function LatestLetterHighlightCard({
  variant,
  letter,
  onView,
}: {
  variant: 'MASUK' | 'KELUAR';
  letter: LetterSummary | null;
  onView: (letterId: string) => void;
}) {
  const isMasuk = variant === 'MASUK';

  return (
    <div className="flex flex-col justify-between rounded-xl border border-[#e2e8f0] bg-[#f8fafc]/70 p-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              isMasuk
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-sky-200 bg-sky-50 text-sky-700'
            }`}
          >
            {isMasuk ? 'Surat Masuk' : 'Surat Keluar'}
          </span>

          {letter && (
            <span className="font-mono text-xs font-semibold text-[#0f172a]">
              No. {letter.letterNumber}
            </span>
          )}
        </div>

        {letter ? (
          <div className="mt-3 space-y-1.5">
            <h3 className="line-clamp-2 text-sm font-bold text-[#0f172a]">
              {letter.title}
            </h3>
            <p className="line-clamp-1 text-xs font-medium text-[#475569]">
              {isMasuk ? 'Dari: ' : 'Kepada: '}
              {letter.senderOrRecipient}
            </p>
            <p className="flex items-center gap-1.5 text-[11px] text-[#64748b]">
              <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{formatRecordedAtId(letter.recordedAt)}</span>
            </p>
          </div>
        ) : (
          <div className="mt-4 rounded-xl border border-dashed border-[#cbd5e1] bg-white px-4 py-5 text-center">
            <p className="text-xs font-semibold text-[#475569]">
              Belum ada surat tercatat
            </p>
            <p className="mt-1 text-[11px] text-[#94a3b8]">
              {isMasuk
                ? 'Surat Masuk yang direkam akan tampil di sini.'
                : 'Surat Keluar yang direkam akan tampil di sini.'}
            </p>
          </div>
        )}
      </div>

      {letter && (
        <div className="mt-4 flex items-center justify-between gap-2 border-t border-[#e2e8f0] pt-3">
          <span className="inline-flex items-center rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
            {letter.categoryName}
          </span>
          <button
            type="button"
            onClick={() => onView(letter.id)}
            className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f1f5f9]"
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lihat</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function DashboardClient({
  userRole,
  jobTitle,
  greeting,
  firstName,
  todayLabel,
  initialSummary,
  initialCategories,
}: DashboardClientProps) {
  const canWriteLetters = canAccess(userRole, 'letters:write');

  const [syncedServerProps, setSyncedServerProps] = useState({
    summary: initialSummary,
    categories: initialCategories,
  });

  const [summary, setSummary] = useState<DashboardSummary>(initialSummary);
  const [categories, setCategories] =
    useState<LetterCategoryItem[]>(initialCategories);

  const [detailLetterId, setDetailLetterId] = useState<string | null>(null);
  const [editingLetter, setEditingLetter] = useState<LetterDetail | null>(null);
  const [toast, setToast] = useState<ToastBanner | null>(null);

  if (
    syncedServerProps.summary !== initialSummary ||
    syncedServerProps.categories !== initialCategories
  ) {
    setSyncedServerProps({
      summary: initialSummary,
      categories: initialCategories,
    });
    setSummary(initialSummary);
    setCategories(initialCategories);
  }

  const refreshAbortRef = useRef<AbortController | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    refreshAbortRef.current?.abort();
  }, [initialSummary, initialCategories]);

  useEffect(() => {
    return () => {
      refreshAbortRef.current?.abort();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(nextToast: ToastBanner, durationMs = 5000) {
    setToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }

  async function refreshDashboardSummary() {
    refreshAbortRef.current?.abort();
    const controller = new AbortController();
    refreshAbortRef.current = controller;

    try {
      const response = await fetch('/api/dashboard', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        return;
      }
      const payload = (await response
        .json()
        .catch(() => null)) as DashboardSummary | null;
      if (payload && !controller.signal.aborted) {
        setSummary(payload);
      }
    } catch {
      // Ignore abort or transient refresh failures.
    }
  }

  function handleCategoryCreated(created: CreatedLetterCategory) {
    setCategories((prev) => {
      if (prev.some((c) => c.id === created.id)) {
        return prev;
      }
      return [...prev, { id: created.id, name: created.name, count: 0 }].sort(
        (a, b) => a.name.localeCompare(b.name, 'id')
      );
    });
  }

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
          {jobTitle}
        </span>
      </div>

      {toast && (
        <div
          role={toast.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Tutup pemberitahuan"
            className="cursor-pointer rounded p-1 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Total Arsip
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            {summary.kpis.totalLetters.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            {summary.kpis.totalLetters === 0
              ? 'Belum ada surat tercatat'
              : 'Surat Masuk & Surat Keluar'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Surat Bulan Ini
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            {summary.kpis.lettersThisMonth.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">Periode bulan berjalan</p>
        </div>

        <div className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-[#64748b] uppercase">
              Dokumen Lain
            </p>
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
              <FolderOpen className="h-4 w-4" aria-hidden="true" />
            </div>
          </div>
          <p className="mt-3 text-3xl font-bold tracking-tight text-[#0f172a]">
            {summary.kpis.totalOtherDocuments.toLocaleString('id-ID')}
          </p>
          <p className="mt-1 text-xs text-[#64748b]">
            Dokumen internal &amp; non-surat
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-8">
          <section
            aria-labelledby="latest-letters-heading"
            className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e2e8f0] pb-4">
              <div>
                <h2
                  id="latest-letters-heading"
                  className="text-base font-bold text-[#0f172a]"
                >
                  Surat Terakhir Disimpan
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Referensi cepat nomor surat masuk dan keluar terakhir
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2.5 py-1 text-[11px] font-semibold text-[#4338ca]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#4f46e5]"
                  aria-hidden="true"
                />
                Diperbarui otomatis
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              <LatestLetterHighlightCard
                variant="MASUK"
                letter={summary.latestMasuk}
                onView={(id) => setDetailLetterId(id)}
              />
              <LatestLetterHighlightCard
                variant="KELUAR"
                letter={summary.latestKeluar}
                onView={(id) => setDetailLetterId(id)}
              />
            </div>
          </section>

          <section
            aria-labelledby="recent-letters-heading"
            className="rounded-2xl border border-[#e2e8f0] bg-white shadow-2xs"
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#e2e8f0] px-5 py-4">
              <div>
                <h2
                  id="recent-letters-heading"
                  className="text-base font-bold text-[#0f172a]"
                >
                  Arsip Terbaru
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  Maksimal 5 surat terakhir yang direkam ke sistem
                </p>
              </div>

              <Link
                href="/arsip-surat"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#4f46e5] transition-colors hover:text-[#4338ca]"
              >
                <span>Lihat semua</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {summary.recentLetters.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-2xl bg-[#f1f5f9] text-[#64748b]">
                  <Inbox className="h-5 w-5" aria-hidden="true" />
                </div>
                <p className="text-sm font-bold text-[#0f172a]">
                  Belum ada surat tercatat
                </p>
                <p className="mt-1 max-w-sm text-xs text-[#64748b]">
                  {canWriteLetters
                    ? 'Mulai catat Surat Masuk atau Surat Keluar melalui menu Arsip Surat atau tombol Upload di atas.'
                    : 'Daftar surat yang baru direkam akan tampil di sini.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="border-b border-[#e2e8f0] bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                      <th scope="col" className="px-5 py-3 whitespace-nowrap">
                        Nomor Surat
                      </th>
                      <th scope="col" className="px-4 py-3">
                        Judul / Perihal
                      </th>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Jenis
                      </th>
                      <th scope="col" className="px-4 py-3 whitespace-nowrap">
                        Tgl. Rekam
                      </th>
                      <th
                        scope="col"
                        className="px-5 py-3 text-right whitespace-nowrap"
                      >
                        Aksi
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[#e2e8f0] text-sm">
                    {summary.recentLetters.map((letter) => {
                      const formatLabel = getFileFormatLabel(
                        letter.fileAsset.mimeType,
                        letter.fileAsset.originalFilename
                      );
                      const isMasuk = letter.letterType === 'MASUK';

                      return (
                        <tr
                          key={letter.id}
                          onClick={() => setDetailLetterId(letter.id)}
                          className="cursor-pointer transition-colors hover:bg-[#f8fafc]"
                        >
                          <td className="px-5 py-3.5 align-top whitespace-nowrap">
                            <span className="font-mono text-xs font-semibold text-[#0f172a]">
                              {letter.letterNumber}
                            </span>
                          </td>

                          <td className="max-w-xs px-4 py-3.5 align-top">
                            <p className="line-clamp-1 font-semibold text-[#0f172a]">
                              {letter.title}
                            </p>
                            <p className="mt-1 flex items-center gap-1.5 text-xs text-[#64748b]">
                              <span>{letter.categoryName}</span>
                              <span className="text-[#cbd5e1]">·</span>
                              <span className="inline-flex items-center gap-1 font-medium text-[#475569]">
                                {formatLabel === 'PDF' ? (
                                  <FileText
                                    className="h-3 w-3 text-[#4f46e5]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <FileImage
                                    className="h-3 w-3 text-sky-600"
                                    aria-hidden="true"
                                  />
                                )}
                                <span>{formatLabel}</span>
                              </span>
                            </p>
                          </td>

                          <td className="px-4 py-3.5 align-top whitespace-nowrap">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                isMasuk
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-sky-200 bg-sky-50 text-sky-700'
                              }`}
                            >
                              {isMasuk ? 'Masuk' : 'Keluar'}
                            </span>
                          </td>

                          <td className="px-4 py-3.5 align-top text-xs whitespace-nowrap text-[#64748b]">
                            {formatRecordedAtId(letter.recordedAt)}
                          </td>

                          <td
                            className="px-5 py-3.5 text-right align-top whitespace-nowrap"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setDetailLetterId(letter.id)}
                                aria-label={`Lihat ${letter.title}`}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#334155] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                              >
                                <Eye
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                                <span>Lihat</span>
                              </button>
                              <a
                                href={`/api/files/${letter.fileAsset.id}/download`}
                                download={letter.fileAsset.originalFilename}
                                aria-label={`Download ${letter.fileAsset.originalFilename}`}
                                title="Unduh file"
                                className="inline-flex items-center justify-center rounded-lg border border-[#e2e8f0] bg-white p-1.5 text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                              >
                                <Download
                                  className="h-3.5 w-3.5"
                                  aria-hidden="true"
                                />
                              </a>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-6 lg:col-span-4">
          <section
            aria-labelledby="daily-tasks-heading"
            className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
          >
            <div className="border-b border-[#e2e8f0] pb-4">
              <h2
                id="daily-tasks-heading"
                className="text-base font-bold text-[#0f172a]"
              >
                Yang Harus Dilakukan Hari Ini
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Ringkasan tindak lanjut harian &amp; kesiapan cadangan data
              </p>
            </div>

            <div className="mt-4 space-y-3.5">
              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#eef2ff] text-[#4f46e5]">
                    <Send className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0f172a]">
                        Disposisi Belum Ditindaklanjuti
                      </p>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#64748b] ring-1 ring-[#e2e8f0]">
                        Fase 3
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
                      Daftar disposisi masuk berstatus Belum dibaca dan Diproses
                      akan tampil di sini saat modul Disposisi aktif.
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                    <HardDrive className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#0f172a]">
                        Status Backup Terakhir
                      </p>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-[#64748b] ring-1 ring-[#e2e8f0]">
                        Fase 3
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#64748b]">
                      Status cadangan otomatis ke Google Drive dan waktu backup
                      terbaru akan ditampilkan di panel ini.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>

      <LetterDetailDrawer
        letterId={detailLetterId}
        open={detailLetterId !== null}
        onClose={() => setDetailLetterId(null)}
        userRole={userRole}
        onEdit={
          canWriteLetters
            ? (letter) => {
                setDetailLetterId(null);
                setEditingLetter(letter);
              }
            : undefined
        }
        onDeleted={() => {
          void refreshDashboardSummary();
          showToast({
            type: 'success',
            message: 'Arsip surat berhasil dihapus',
          });
        }}
      />

      <LetterFormDrawer
        open={editingLetter !== null}
        onClose={() => setEditingLetter(null)}
        categories={categories}
        onCategoryCreated={handleCategoryCreated}
        initialLetter={editingLetter}
        onSaved={() => {
          setEditingLetter(null);
          void refreshDashboardSummary();
          showToast({
            type: 'success',
            message: 'Perubahan arsip surat berhasil disimpan',
          });
        }}
      />
    </div>
  );
}
