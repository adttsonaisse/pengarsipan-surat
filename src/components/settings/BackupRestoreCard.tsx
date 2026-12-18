'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  DatabaseBackup,
  History,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  X,
  XCircle,
} from 'lucide-react';
import type { BackupFrequency, BackupTrigger } from '@/db/schema';
import type {
  BackupJobListResult,
  BackupJobRecord,
} from '@/lib/backup/engine';
import {
  formatRecordedAtId,
  formatSizeId,
} from '@/components/archive/letter-formatters';

export type BackupRestoreCardProps = {
  autoBackupEnabled: boolean;
  backupFrequency: BackupFrequency;
  backupTime: string;
  backupTimeError?: string | null;
  isScheduleDirty?: boolean;
  onAutoBackupEnabledChange: (enabled: boolean) => void;
  onBackupFrequencyChange: (frequency: BackupFrequency) => void;
  onBackupTimeChange: (time: string) => void;
  initialBackups: BackupJobListResult;
  disabled?: boolean;
  onNotify: (toast: { type: 'success' | 'error'; message: string }) => void;
  onRestored: () => void;
};

const BACKUP_FREQUENCY_OPTIONS: ReadonlyArray<{
  value: BackupFrequency;
  label: string;
}> = [
  { value: 'DAILY', label: 'Setiap hari' },
  { value: 'WEEKLY', label: 'Setiap minggu' },
  { value: 'MONTHLY', label: 'Setiap bulan' },
];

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

function getTriggerBadgeClass(triggerType: BackupTrigger): string {
  switch (triggerType) {
    case 'OTOMATIS':
      return 'border-[#c7d2fe] bg-[#eef2ff] text-[#4338ca]';
    case 'MANUAL':
      return 'border-sky-200 bg-sky-50 text-sky-700';
    case 'PRE_RESTORE':
      return 'border-amber-200 bg-amber-50 text-amber-800';
  }
}

function mergeUniqueJobs(
  existing: BackupJobRecord[],
  incoming: BackupJobRecord[]
): BackupJobRecord[] {
  const seenIds = new Set(existing.map((job) => job.id));
  const merged = [...existing];
  for (const job of incoming) {
    if (!seenIds.has(job.id)) {
      merged.push(job);
      seenIds.add(job.id);
    }
  }
  return merged;
}

function getBackupListSignature(data: BackupJobListResult): string {
  const latest = data.latestBackup;
  return JSON.stringify([
    data.total,
    latest?.id ?? null,
    latest?.status ?? null,
    latest?.finishedAt ?? null,
    latest?.startedAt ?? null,
  ]);
}

function RestoreConfirmationModal({
  targetJob,
  onClose,
  onSuccess,
  onReloadBackups,
}: {
  targetJob: BackupJobRecord;
  onClose: () => void;
  onSuccess: () => void;
  onReloadBackups: () => Promise<void>;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isRestoring) {
          onClose();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isRestoring, onClose]);

  async function handleConfirmRestore() {
    if (!confirmed || isRestoring) {
      return;
    }

    setIsRestoring(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/backups/${targetJob.id}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: true }),
      });

      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        rolledBack?: boolean;
      } | null;

      await onReloadBackups();
      window.dispatchEvent(new Event('earsip:dispositions-refresh'));

      if (!response.ok || !payload?.ok) {
        setErrorMessage(
          payload?.error ?? 'Gagal menjalankan restore database'
        );
        setIsRestoring(false);
        return;
      }

      window.dispatchEvent(new Event('earsip:quota-refresh'));
      onSuccess();
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server saat memulihkan database.');
      setIsRestoring(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isRestoring) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-backup-modal-title"
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#e2e8f0] bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="restore-backup-modal-title"
                className="text-sm font-bold text-[#0f172a]"
              >
                Konfirmasi Restore Database
              </h3>
              <p className="text-xs text-[#64748b]">
                Pemulihan titik cadangan berisiko tinggi
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isRestoring}
            aria-label="Tutup dialog konfirmasi restore"
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 px-5 py-4">
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5 text-xs">
            <p className="font-semibold text-[#64748b]">Titik cadangan dipilih</p>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span
                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getTriggerBadgeClass(targetJob.triggerType)}`}
              >
                {formatBackupTriggerLabel(targetJob.triggerType)}
              </span>
              <span className="font-semibold text-[#0f172a]">
                {targetJob.totalFiles.toLocaleString('id-ID')} file ·{' '}
                {formatSizeId(targetJob.totalSizeBytes)}
              </span>
            </div>
            <p
              suppressHydrationWarning
              className="mt-2 flex items-center gap-1.5 text-[#475569]"
            >
              <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {formatRecordedAtId(targetJob.finishedAt ?? targetJob.startedAt)}
              </span>
            </p>
          </div>

          <div
            role="note"
            className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <p className="font-bold">
                Seluruh data saat ini (arsip surat, dokumen lain, disposisi,
                pengguna, dan pengaturan) akan diganti dengan data dari backup
                ini.
              </p>
            </div>
            <p className="pl-6 leading-relaxed text-rose-800">
              Sebelum pemulihan dijalankan, sistem otomatis membuat snapshot
              cadangan <span className="font-semibold">Pra-Restore</span> dan
              melakukan rollback otomatis jika terjadi kegagalan di tengah
              proses.
            </p>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#e2e8f0] bg-white p-3 text-xs text-[#0f172a] transition-colors hover:bg-[#f8fafc]">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={isRestoring}
              onChange={(event) => setConfirmed(event.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#cbd5e1] text-[#4f46e5] focus:ring-[#4f46e5]"
            />
            <span className="leading-relaxed font-medium">
              Saya memahami bahwa data database saat ini akan ditimpa dan
              diganti dengan titik cadangan di atas.
            </span>
          </label>

          {isRestoring && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2.5 text-xs font-medium text-[#312e81]"
            >
              <Loader2
                className="h-4 w-4 shrink-0 animate-spin text-[#4f46e5]"
                aria-hidden="true"
              />
              <span>
                Membuat snapshot pra-restore dan memulihkan database. Mohon
                tunggu...
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            disabled={isRestoring}
            className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirmRestore}
            disabled={!confirmed || isRestoring}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isRestoring && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>{isRestoring ? 'Memulihkan...' : 'Konfirmasi Restore'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function BackupRestoreCard({
  autoBackupEnabled,
  backupFrequency,
  backupTime,
  backupTimeError,
  isScheduleDirty = false,
  onAutoBackupEnabledChange,
  onBackupFrequencyChange,
  onBackupTimeChange,
  initialBackups,
  disabled = false,
  onNotify,
  onRestored,
}: BackupRestoreCardProps) {
  const [syncedServerSignature, setSyncedServerSignature] = useState(() =>
    getBackupListSignature(initialBackups)
  );
  const [backupData, setBackupData] =
    useState<BackupJobListResult>(initialBackups);

  const nextServerSignature = getBackupListSignature(initialBackups);
  if (nextServerSignature !== syncedServerSignature) {
    setSyncedServerSignature(nextServerSignature);
    const currentClientSignature = getBackupListSignature(backupData);
    const hasExpandedSameState =
      currentClientSignature === nextServerSignature &&
      backupData.items.length > initialBackups.items.length;
    if (!hasExpandedSameState) {
      setBackupData(initialBackups);
    }
  }

  const [isRunningManual, setIsRunningManual] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupJobRecord | null>(
    null
  );
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const isBusy =
    disabled ||
    isRunningManual ||
    retryingJobId !== null ||
    restoreTarget !== null;

  const reloadBackups = useCallback(
    async (limitOverride?: number) => {
      const expandedDelta =
        backupData.items.length > 10 && !backupData.hasMore ? 1 : 0;
      const targetLimit = Math.min(
        100,
        Math.max(10, limitOverride ?? backupData.items.length + expandedDelta)
      );
      try {
        const response = await fetch(
          `/api/backups?offset=0&limit=${targetLimit}`,
          {
            method: 'GET',
            cache: 'no-store',
          }
        );
        if (!response.ok) {
          return;
        }
        const payload = (await response
          .json()
          .catch(() => null)) as BackupJobListResult | null;
        if (payload && Array.isArray(payload.items)) {
          setBackupData(payload);
        }
      } catch {
        // Ignore transient reload failures after mutation.
      }
    },
    [backupData.hasMore, backupData.items.length]
  );

  async function executeBackupAction({
    endpoint,
    successMessage,
    fallbackErrorMessage,
    networkErrorMessage,
  }: {
    endpoint: string;
    successMessage: string;
    fallbackErrorMessage: string;
    networkErrorMessage: string;
  }) {
    setActionFeedback(null);

    try {
      const response = await fetch(endpoint, { method: 'POST' });
      const payload = (await response.json().catch(() => null)) as {
        backup?: BackupJobRecord;
        error?: string;
      } | null;

      await reloadBackups();
      window.dispatchEvent(new Event('earsip:dispositions-refresh'));

      if (response.ok && payload?.backup?.status === 'BERHASIL') {
        window.dispatchEvent(new Event('earsip:quota-refresh'));
        setActionFeedback({ type: 'success', message: successMessage });
        onNotify({ type: 'success', message: successMessage });
      } else {
        const msg = payload?.error ?? fallbackErrorMessage;
        setActionFeedback({ type: 'error', message: msg });
        onNotify({ type: 'error', message: msg });
      }
    } catch {
      setActionFeedback({ type: 'error', message: networkErrorMessage });
      onNotify({ type: 'error', message: networkErrorMessage });
    }
  }

  async function handleRunManualBackup() {
    if (isRunningManual || retryingJobId !== null) {
      return;
    }

    setIsRunningManual(true);
    try {
      await executeBackupAction({
        endpoint: '/api/backups/run',
        successMessage: 'Backup manual berhasil diselesaikan.',
        fallbackErrorMessage: 'Gagal menjalankan backup database',
        networkErrorMessage:
          'Gagal terhubung ke server saat menjalankan backup.',
      });
    } finally {
      setIsRunningManual(false);
    }
  }

  async function handleRetryBackup(jobId: string) {
    if (isRunningManual || retryingJobId !== null) {
      return;
    }

    setRetryingJobId(jobId);
    try {
      await executeBackupAction({
        endpoint: `/api/backups/${jobId}/retry`,
        successMessage: 'Ulangi backup berhasil diselesaikan.',
        fallbackErrorMessage: 'Gagal mengulang backup database',
        networkErrorMessage: 'Gagal terhubung ke server saat mengulang backup.',
      });
    } finally {
      setRetryingJobId(null);
    }
  }

  async function handleLoadMore() {
    if (isLoadingMore || !backupData.hasMore) {
      return;
    }

    setIsLoadingMore(true);
    try {
      const response = await fetch(
        `/api/backups?offset=${backupData.items.length}&limit=100`,
        {
          method: 'GET',
          cache: 'no-store',
        }
      );
      const payload = (await response
        .json()
        .catch(() => null)) as BackupJobListResult | null;

      if (!response.ok || !payload || !Array.isArray(payload.items)) {
        onNotify({
          type: 'error',
          message: 'Gagal memuat seluruh riwayat backup.',
        });
        return;
      }

      setBackupData((prev) => ({
        latestBackup: payload.latestBackup ?? prev.latestBackup,
        items: mergeUniqueJobs(prev.items, payload.items),
        total: payload.total,
        hasMore: payload.hasMore,
      }));
    } catch {
      onNotify({
        type: 'error',
        message: 'Gagal terhubung ke server saat memuat riwayat backup.',
      });
    } finally {
      setIsLoadingMore(false);
    }
  }

  const latest = backupData.latestBackup;

  return (
    <section
      aria-labelledby="backup-restore-heading"
      className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
            <DatabaseBackup className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="backup-restore-heading"
                className="text-base font-bold text-[#0f172a]"
              >
                Backup &amp; Restore
              </h2>
              {isScheduleDirty && (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Jadwal diubah
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Pencadangan database otomatis, eksekusi manual, riwayat, dan
              pemulihan titik cadangan
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRunManualBackup}
          disabled={isRunningManual || retryingJobId !== null}
          className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isRunningManual ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>
            {isRunningManual ? 'Membuat backup...' : 'Backup sekarang'}
          </span>
        </button>
      </div>

      {/* Status terakhir banner */}
      <div className="mt-5">
        {latest === null ? (
          <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] px-4 py-3.5">
            <p className="text-xs font-bold text-[#475569]">
              Status terakhir: Belum ada riwayat backup
            </p>
            <p className="mt-0.5 text-[11px] text-[#64748b]">
              Klik <span className="font-semibold">Backup sekarang</span> untuk
              membuat cadangan database pertama atau aktifkan jadwal otomatis.
            </p>
          </div>
        ) : latest.status === 'BERHASIL' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5">
            <div className="flex items-start gap-2.5">
              <CheckCircle2
                className="mt-0.5 h-4.5 w-4.5 shrink-0 text-emerald-600"
                aria-hidden="true"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-bold text-emerald-950">
                    Status terakhir: Berhasil
                  </p>
                  <span className="rounded-full border border-emerald-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                    {formatBackupTriggerLabel(latest.triggerType)}
                  </span>
                </div>
                <p
                  suppressHydrationWarning
                  className="mt-1 text-xs text-emerald-800"
                >
                  {formatRecordedAtId(latest.finishedAt ?? latest.startedAt)} ·{' '}
                  {latest.totalFiles.toLocaleString('id-ID')} file ·{' '}
                  {formatSizeId(latest.totalSizeBytes)}
                </p>
              </div>
            </div>

            {latest.storageKey && (
              <button
                type="button"
                onClick={() => setRestoreTarget(latest)}
                disabled={isBusy}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100/70 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restore</span>
              </button>
            )}
          </div>
        ) : latest.status === 'GAGAL' ? (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50/80 px-4 py-3.5">
            <div className="flex items-start gap-2.5">
              <XCircle
                className="mt-0.5 h-4.5 w-4.5 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-bold text-rose-950">
                    Status terakhir: Gagal
                  </p>
                  <span className="rounded-full border border-rose-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                    {formatBackupTriggerLabel(latest.triggerType)}
                  </span>
                </div>
                <p className="mt-1 text-xs font-medium text-rose-800">
                  {latest.errorMessage ?? 'Proses backup gagal dijalankan'}
                </p>
                <p
                  suppressHydrationWarning
                  className="mt-0.5 text-[11px] text-rose-700"
                >
                  {formatRecordedAtId(latest.finishedAt ?? latest.startedAt)}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleRetryBackup(latest.id)}
              disabled={isRunningManual || retryingJobId !== null}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100/60 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {retryingJobId === latest.id ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {retryingJobId === latest.id ? 'Mengulang...' : 'Coba lagi'}
              </span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-3.5 text-xs font-semibold text-[#312e81]">
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-[#4f46e5]"
              aria-hidden="true"
            />
            <span>Status terakhir: Sedang berjalan...</span>
          </div>
        )}
      </div>

      {actionFeedback && (
        <div
          role={actionFeedback.type === 'error' ? 'alert' : 'status'}
          className={`mt-3 flex items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            actionFeedback.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionFeedback.type === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{actionFeedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setActionFeedback(null)}
            aria-label="Tutup pemberitahuan backup"
            className="cursor-pointer rounded p-0.5 hover:bg-black/5"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Schedule settings */}
      <div className="mt-5 grid grid-cols-1 gap-4 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4 md:grid-cols-3">
        <div className="flex items-center justify-between gap-3 md:flex-col md:items-start md:justify-center">
          <div>
            <span
              id="auto-backup-switch-label"
              className="block text-xs font-semibold text-[#0f172a]"
            >
              Jadwal backup otomatis
            </span>
            <span className="mt-0.5 block text-[11px] text-[#64748b]">
              {autoBackupEnabled
                ? 'Aktif menjalankan pencadangan terjadwal'
                : 'Jadwal otomatis dinonaktifkan'}
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              role="switch"
              aria-checked={autoBackupEnabled}
              aria-labelledby="auto-backup-switch-label"
              disabled={disabled}
              onClick={() => onAutoBackupEnabledChange(!autoBackupEnabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-55 ${
                autoBackupEnabled ? 'bg-[#4f46e5]' : 'bg-[#cbd5e1]'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition-transform ${
                  autoBackupEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
            <span
              className={`text-xs font-bold ${
                autoBackupEnabled ? 'text-[#4338ca]' : 'text-[#64748b]'
              }`}
            >
              {autoBackupEnabled ? 'On' : 'Off'}
            </span>
          </div>
        </div>

        <div>
          <label
            htmlFor="backup-frequency-select"
            className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
          >
            Frekuensi
          </label>
          <select
            id="backup-frequency-select"
            value={backupFrequency}
            disabled={disabled}
            onChange={(event) =>
              onBackupFrequencyChange(event.target.value as BackupFrequency)
            }
            className="w-full rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-medium text-[#0f172a] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {BACKUP_FREQUENCY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="backup-time-input"
            className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
          >
            Jam (WIB)
          </label>
          <input
            id="backup-time-input"
            type="time"
            value={backupTime}
            disabled={disabled}
            onChange={(event) => onBackupTimeChange(event.target.value)}
            aria-invalid={Boolean(backupTimeError)}
            className={`w-full rounded-xl border bg-white px-3 py-2 text-xs font-semibold text-[#0f172a] tabular-nums transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
              backupTimeError
                ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/15'
                : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
            }`}
          />
          {backupTimeError && (
            <p
              role="alert"
              className="mt-1 text-[11px] font-medium text-rose-600"
            >
              {backupTimeError}
            </p>
          )}
        </div>
      </div>

      {/* Riwayat backup */}
      <div className="mt-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-[#64748b]" aria-hidden="true" />
            <h3 className="text-xs font-bold text-[#0f172a]">
              Riwayat backup
            </h3>
            <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
              {backupData.total.toLocaleString('id-ID')}
            </span>
          </div>

          {backupData.items.length > 0 && (
            <p className="text-[11px] text-[#64748b]">
              Menampilkan {backupData.items.length} dari {backupData.total}{' '}
              riwayat
            </p>
          )}
        </div>

        {backupData.items.length === 0 ? (
          <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-4 py-8 text-center">
            <p className="text-xs font-semibold text-[#475569]">
              Belum ada riwayat eksekusi backup
            </p>
            <p className="mt-1 text-[11px] text-[#64748b]">
              Riwayat backup manual, otomatis, maupun pra-restore akan tercatat
              di sini.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#e2e8f0] overflow-hidden rounded-xl border border-[#e2e8f0] bg-white">
            {backupData.items.map((job) => {
              const isJobRetrying = retryingJobId === job.id;
              return (
                <li
                  key={job.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-[#f8fafc]"
                >
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div className="mt-0.5 shrink-0">
                      {job.status === 'BERHASIL' ? (
                        <CheckCircle2
                          className="h-4.5 w-4.5 text-emerald-600"
                          aria-label="Berhasil"
                        />
                      ) : job.status === 'GAGAL' ? (
                        <XCircle
                          className="h-4.5 w-4.5 text-rose-600"
                          aria-label="Gagal"
                        />
                      ) : (
                        <Loader2
                          className="h-4.5 w-4.5 animate-spin text-[#4f46e5]"
                          aria-label="Sedang berjalan"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getTriggerBadgeClass(job.triggerType)}`}
                        >
                          {formatBackupTriggerLabel(job.triggerType)}
                        </span>
                        <span
                          suppressHydrationWarning
                          className="text-xs font-semibold text-[#0f172a]"
                        >
                          {formatRecordedAtId(job.finishedAt ?? job.startedAt)}
                        </span>
                        {job.status === 'BERHASIL' && (
                          <span className="text-xs font-medium text-[#64748b]">
                            · {job.totalFiles.toLocaleString('id-ID')} file ·{' '}
                            {formatSizeId(job.totalSizeBytes)}
                          </span>
                        )}
                      </div>

                      {job.status === 'GAGAL' && (
                        <p className="mt-1 text-xs font-medium text-rose-700">
                          {job.errorMessage ?? 'Proses backup gagal dijalankan'}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="shrink-0">
                    {job.status === 'BERHASIL' && job.storageKey && (
                      <button
                        type="button"
                        onClick={() => setRestoreTarget(job)}
                        disabled={isBusy}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] hover:text-[#4338ca] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Restore</span>
                      </button>
                    )}

                    {job.status === 'GAGAL' && (
                      <button
                        type="button"
                        onClick={() => handleRetryBackup(job.id)}
                        disabled={isRunningManual || retryingJobId !== null}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isJobRetrying ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <RotateCcw
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>{isJobRetrying ? 'Mengulang...' : 'Coba lagi'}</span>
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {backupData.hasMore && (
          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={handleLoadMore}
              disabled={isLoadingMore}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isLoadingMore && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>
                {isLoadingMore ? 'Memuat...' : 'Lihat semua'}
              </span>
            </button>
          </div>
        )}
      </div>

      {restoreTarget && (
        <RestoreConfirmationModal
          key={restoreTarget.id}
          targetJob={restoreTarget}
          onClose={() => setRestoreTarget(null)}
          onReloadBackups={() => reloadBackups()}
          onSuccess={() => {
            onRestored();
          }}
        />
      )}
    </section>
  );
}
