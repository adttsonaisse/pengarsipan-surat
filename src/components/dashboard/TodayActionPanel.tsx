'use client';

import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  HardDrive,
  Loader2,
  Send,
  XCircle,
} from 'lucide-react';
import type { BackupTrigger, UserRole } from '@/db/schema';
import type { LatestBackupSummary } from '@/lib/archive/dashboard';
import { canAccess } from '@/lib/auth/permissions';
import type { ActionableDispositionItem } from '@/lib/dispositions/service';
import {
  formatRecordedAtId,
  formatRelativeTimeId,
  formatSizeId,
  getDispositionBadgeMeta,
} from '@/components/archive/letter-formatters';

export type TodayActionPanelProps = {
  userRole: UserRole;
  actionableDispositions: {
    totalActionable: number;
    items: ActionableDispositionItem[];
  };
  latestBackup: LatestBackupSummary | null;
};

function formatBackupTriggerLabel(triggerType: BackupTrigger): string {
  switch (triggerType) {
    case 'OTOMATIS':
      return 'Otomatis';
    case 'MANUAL':
      return 'Manual';
    case 'PRE_RESTORE':
      return 'Pra-Restore';
  }
}

export function TodayActionPanel({
  userRole,
  actionableDispositions,
  latestBackup,
}: TodayActionPanelProps) {
  const canManageSettings = canAccess(userRole, 'settings:manage');
  const visibleItems = actionableDispositions.items.slice(0, 2);
  const remainingCount = Math.max(
    0,
    actionableDispositions.totalActionable - visibleItems.length
  );

  return (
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
          Ringkasan tindak lanjut disposisi &amp; kesiapan cadangan data
        </p>
      </div>

      <div className="mt-4 space-y-4">
        <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#eef2ff] text-[#4f46e5]">
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <h3 className="text-xs font-bold text-[#0f172a]">
                Disposisi belum ditindaklanjuti
              </h3>
            </div>
            <span
              className={`inline-flex min-w-[24px] items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-bold ${
                actionableDispositions.totalActionable > 0
                  ? 'border border-rose-200 bg-rose-50 text-rose-700'
                  : 'border border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}
            >
              {actionableDispositions.totalActionable.toLocaleString('id-ID')}
            </span>
          </div>

          {visibleItems.length === 0 ? (
            <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3">
              <CheckCircle2
                className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div>
                <p className="text-xs font-semibold text-emerald-900">
                  Semua disposisi sudah ditindaklanjuti
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-emerald-700">
                  Tidak ada disposisi berstatus Belum dibaca atau Diproses saat ini.
                </p>
              </div>
            </div>
          ) : (
            <>
              <ul className="mt-3 space-y-2.5">
                {visibleItems.map((item) => {
                  const badge = getDispositionBadgeMeta(item.status);
                  return (
                    <li key={item.recipientId}>
                      <Link
                        href="/disposisi"
                        className={`block rounded-xl border border-[#e2e8f0] p-3 transition-colors hover:border-[#c7d2fe] hover:bg-white ${
                          item.status === 'BELUM_DIBACA'
                            ? 'bg-[#fffcfc]'
                            : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-mono text-[11px] font-semibold text-[#0f172a]">
                            {item.letterNumber}
                          </span>
                          <span
                            className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${badge.badgeClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${badge.dotClass}`}
                              aria-hidden="true"
                            />
                            {badge.label}
                          </span>
                        </div>

                        <p className="mt-1.5 line-clamp-1 text-xs font-bold text-[#0f172a]">
                          {item.letterTitle}
                        </p>

                        <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#64748b]">
                          <span className="truncate">
                            {item.senderName}
                            {userRole !== 'BAGIAN'
                              ? ` · ${item.departmentName}`
                              : ''}
                          </span>
                          <span
                            suppressHydrationWarning
                            className="shrink-0 font-medium text-[#94a3b8]"
                          >
                            {formatRelativeTimeId(item.createdAt)}
                          </span>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ul>

              <div className="mt-3 border-t border-[#e2e8f0] pt-2.5">
                <Link
                  href="/disposisi"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#4f46e5] transition-colors hover:text-[#4338ca]"
                >
                  <span>
                    {remainingCount > 0
                      ? `Lihat ${remainingCount} disposisi lainnya`
                      : 'Lihat semua disposisi'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            </>
          )}
        </div>

        <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                  latestBackup?.status === 'BERHASIL'
                    ? 'bg-emerald-50 text-emerald-600'
                    : latestBackup?.status === 'GAGAL'
                      ? 'bg-rose-50 text-rose-600'
                      : latestBackup?.status === 'BERJALAN'
                        ? 'bg-[#eef2ff] text-[#4f46e5]'
                        : 'bg-[#f1f5f9] text-[#64748b]'
                }`}
              >
                {latestBackup?.status === 'BERHASIL' ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                ) : latestBackup?.status === 'GAGAL' ? (
                  <XCircle className="h-4 w-4" aria-hidden="true" />
                ) : latestBackup?.status === 'BERJALAN' ? (
                  <Loader2
                    className="h-4 w-4 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <HardDrive className="h-4 w-4" aria-hidden="true" />
                )}
              </div>
              <h3 className="text-xs font-bold text-[#0f172a]">
                Status backup terakhir
              </h3>
            </div>

            {canManageSettings && (
              <Link
                href="/pengaturan"
                className="text-xs font-semibold text-[#4f46e5] transition-colors hover:text-[#4338ca]"
              >
                Detail
              </Link>
            )}
          </div>

          {latestBackup === null ? (
            <div className="mt-3 rounded-xl border border-dashed border-[#cbd5e1] bg-white p-3">
              <p className="text-xs font-semibold text-[#475569]">
                Belum ada riwayat backup
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-[#94a3b8]">
                Backup database otomatis atau manual belum pernah dijalankan.
              </p>
            </div>
          ) : (
            <div className="mt-3 space-y-2 rounded-xl border border-[#e2e8f0] bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                    latestBackup.status === 'BERHASIL'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : latestBackup.status === 'GAGAL'
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-[#c7d2fe] bg-[#eef2ff] text-[#4338ca]'
                  }`}
                >
                  {latestBackup.status === 'BERHASIL'
                    ? 'Backup Berhasil'
                    : latestBackup.status === 'GAGAL'
                      ? 'Backup Gagal'
                      : 'Sedang Berjalan'}
                </span>
                <span className="text-[11px] font-medium text-[#64748b]">
                  {formatBackupTriggerLabel(latestBackup.triggerType)}
                </span>
              </div>

              <p className="flex items-center gap-1.5 text-[11px] text-[#64748b]">
                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {formatRecordedAtId(
                    latestBackup.finishedAt ?? latestBackup.startedAt
                  )}
                </span>
              </p>

              {latestBackup.status === 'GAGAL' ? (
                <p className="line-clamp-2 text-[11px] font-medium text-rose-700">
                  {latestBackup.errorMessage ??
                    'Proses backup gagal dijalankan. Periksa konfigurasi di Pengaturan.'}
                </p>
              ) : (
                <p className="text-xs font-semibold text-[#0f172a]">
                  {latestBackup.totalFiles.toLocaleString('id-ID')} file ·{' '}
                  {formatSizeId(latestBackup.totalSizeBytes)}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
