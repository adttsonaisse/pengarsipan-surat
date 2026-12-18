'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Cloud,
  FolderOpen,
  HardDrive,
  Loader2,
  Mail,
  RefreshCw,
  Unplug,
  X,
} from 'lucide-react';
import type { StorageDriver } from '@/db/schema';
import type { SystemSettingsDto } from '@/lib/settings/service';
import type { StorageQuota } from '@/lib/storage/types';
import { formatRecordedAtId } from '@/components/archive/letter-formatters';

export type StorageQuotaDto = StorageQuota & {
  unavailable: boolean;
  storageDriver: StorageDriver;
};

export type GoogleDriveCardProps = {
  settings: SystemSettingsDto;
  quota: StorageQuotaDto;
  onQuotaUpdated: (nextQuota: StorageQuotaDto) => void;
  onDisconnected: () => void;
  onNotify: (toast: { type: 'success' | 'error'; message: string }) => void;
};

const BYTES_PER_GB = 1024 ** 3;

function formatGbUsed(bytes: number): string {
  const gb = bytes / BYTES_PER_GB;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(gb);
}

function formatGbTotal(bytes: number): string {
  const gb = bytes / BYTES_PER_GB;
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 1,
  }).format(gb);
}

function formatPercent(percent: number): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 1,
  }).format(percent);
}

function DisconnectDriveModal({
  accountLabel,
  onClose,
  onDisconnected,
}: {
  accountLabel: string;
  onClose: () => void;
  onDisconnected: () => void;
}) {
  const [isDisconnecting, setIsDisconnecting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isDisconnecting) {
          onClose();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isDisconnecting, onClose]);

  async function handleConfirmDisconnect() {
    if (isDisconnecting) {
      return;
    }

    setIsDisconnecting(true);
    setErrorMessage(null);

    try {
      const response = await fetch('/api/integrations/gdrive/disconnect', {
        method: 'POST',
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setErrorMessage(
          payload?.error ?? 'Gagal memutuskan koneksi Google Drive'
        );
        setIsDisconnecting(false);
        return;
      }

      window.dispatchEvent(new Event('earsip:quota-refresh'));
      onDisconnected();
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server. Silakan coba lagi.');
      setIsDisconnecting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isDisconnecting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disconnect-gdrive-title"
        className="w-full max-w-md rounded-2xl border border-[#e2e8f0] bg-white shadow-xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
              <Unplug className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <h3
                id="disconnect-gdrive-title"
                className="text-sm font-bold text-[#0f172a]"
              >
                Putuskan Koneksi Google Drive?
              </h3>
              <p className="text-xs text-[#64748b]">{accountLabel}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isDisconnecting}
            aria-label="Tutup dialog konfirmasi putuskan koneksi"
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <p className="text-xs leading-relaxed text-[#475569]">
            Token autentikasi OAuth Google Drive akan dicabut dari aplikasi.
            Selama koneksi terputus, unggah file arsip baru dan backup otomatis
            ditangguhkan hingga Anda menghubungkan akun Google Drive kembali.
          </p>

          <div
            role="note"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
          >
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              <span className="font-bold">
                File arsip dan cadangan backup di Google Drive TIDAK akan
                dihapus.
              </span>{' '}
              Semua berkas yang sudah tersimpan tetap aman di folder{' '}
              <span className="font-mono font-semibold">/e-Arsip</span>.
            </p>
          </div>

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

        <div className="flex items-center justify-end gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5 rounded-b-2xl">
          <button
            type="button"
            onClick={onClose}
            disabled={isDisconnecting}
            className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={handleConfirmDisconnect}
            disabled={isDisconnecting}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isDisconnecting && (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>
              {isDisconnecting ? 'Memutuskan...' : 'Putuskan Koneksi'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function GoogleDriveCard({
  settings,
  quota,
  onQuotaUpdated,
  onDisconnected,
  onNotify,
}: GoogleDriveCardProps) {
  const [isRefreshingQuota, setIsRefreshingQuota] = useState(false);
  const [disconnectModalOpen, setDisconnectModalOpen] = useState(false);

  const isLocalFallbackMode =
    quota.storageDriver === 'LOCAL' &&
    !settings.gdriveConnected &&
    quota.connected;

  const isConnected =
    quota.storageDriver === 'LOCAL'
      ? settings.gdriveConnected
      : settings.gdriveConnected && !quota.unavailable && quota.connected;

  const hasQuotaData =
    (isConnected || isLocalFallbackMode) &&
    !quota.unavailable &&
    quota.totalBytes > 0;

  const clampedPercent = Math.max(0, Math.min(100, quota.percent));
  const usedGbText = formatGbUsed(quota.usedBytes);
  const totalGbText = formatGbTotal(quota.totalBytes);
  const percentText = formatPercent(clampedPercent);

  const accountEmail = quota.accountEmail ?? settings.gdriveAccountEmail;
  const rootFolder = quota.rootFolder || settings.gdriveRootFolder || '/e-Arsip';
  const lastSyncedAt = quota.lastSyncedAt ?? settings.gdriveLastSyncedAt;

  const barColorClass =
    clampedPercent >= 95
      ? 'bg-rose-500'
      : clampedPercent >= 80
        ? 'bg-amber-500'
        : 'bg-[#4f46e5]';

  async function handleRefreshQuota() {
    if (isRefreshingQuota) {
      return;
    }

    setIsRefreshingQuota(true);
    try {
      const response = await fetch('/api/storage/quota', {
        method: 'GET',
        cache: 'no-store',
      });
      const payload = (await response.json().catch(() => null)) as
        | (StorageQuota & { unavailable?: boolean })
        | null;

      if (!response.ok || !payload) {
        onNotify({
          type: 'error',
          message: 'Gagal memuat ulang kuota penyimpanan.',
        });
        return;
      }

      onQuotaUpdated({
        ...payload,
        unavailable: Boolean(payload.unavailable),
        storageDriver: quota.storageDriver,
      });
      window.dispatchEvent(new Event('earsip:quota-refresh'));
    } catch {
      onNotify({
        type: 'error',
        message: 'Gagal terhubung ke server saat menyegarkan kuota.',
      });
    } finally {
      setIsRefreshingQuota(false);
    }
  }

  return (
    <section
      aria-labelledby="gdrive-storage-heading"
      className="rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
            <Cloud className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2
                id="gdrive-storage-heading"
                className="text-base font-bold text-[#0f172a]"
              >
                Penyimpanan Google Drive
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                  isConnected
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isConnected ? 'bg-emerald-500' : 'bg-rose-500'
                  }`}
                  aria-hidden="true"
                />
                {isConnected ? 'Terhubung' : 'Terputus'}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Lokasi penyimpanan utama berkas surat, dokumen lain, dan cadangan
              database
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRefreshQuota}
            disabled={isRefreshingQuota}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${isRefreshingQuota ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Segarkan kuota</span>
          </button>

          {settings.gdriveConnected && (
            <button
              type="button"
              onClick={() => setDisconnectModalOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-rose-200 bg-white px-3.5 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50"
            >
              <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Putuskan</span>
            </button>
          )}

          {(!settings.gdriveConnected || !isConnected) && (
            <a
              href="/api/integrations/gdrive/connect"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca]"
            >
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Hubungkan Google Drive</span>
            </a>
          )}
        </div>
      </div>

      {!isConnected && !isLocalFallbackMode && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            Koneksi Google Drive sedang terputus atau token OAuth perlu
            diperbarui. Unggah arsip baru dan proses backup ditangguhkan hingga
            akun Google Drive dihubungkan kembali.
          </p>
        </div>
      )}

      {isLocalFallbackMode && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2.5 rounded-xl border border-[#c7d2fe] bg-[#eef2ff]/70 px-4 py-3 text-xs text-[#312e81]"
        >
          <HardDrive
            className="mt-0.5 h-4 w-4 shrink-0 text-[#4f46e5]"
            aria-hidden="true"
          />
          <p className="leading-relaxed">
            Mode penyimpanan lokal aktif (<span className="font-mono font-semibold">STORAGE_DRIVER=local</span>). Integrasi Google Drive OAuth belum terhubung, sementara unggah dan pemantauan kuota tetap berjalan menggunakan direktori lokal.
          </p>
        </div>
      )}

      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-12">
        <dl className="grid grid-cols-1 gap-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:grid-cols-3 lg:col-span-7">
          <div>
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-[#64748b]">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Akun terhubung</span>
            </dt>
            <dd className="mt-1 truncate text-xs font-semibold text-[#0f172a]">
              {accountEmail
                ? accountEmail
                : isLocalFallbackMode
                  ? 'Mode penyimpanan lokal'
                  : 'Belum terhubung'}
            </dd>
          </div>

          <div>
            <dt className="flex items-center gap-1.5 text-[11px] font-semibold text-[#64748b]">
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Folder penyimpanan</span>
            </dt>
            <dd className="mt-1 truncate font-mono text-xs font-semibold text-[#0f172a]">
              {rootFolder}
            </dd>
          </div>

          <div>
            <dt className="text-[11px] font-semibold text-[#64748b]">
              Sinkronisasi terakhir
            </dt>
            <dd
              suppressHydrationWarning
              className="mt-1 text-xs font-semibold text-[#0f172a]"
            >
              {lastSyncedAt ? formatRecordedAtId(lastSyncedAt) : '-'}
            </dd>
          </div>
        </dl>

        <div className="flex flex-col justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-4 lg:col-span-5">
          {hasQuotaData ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0f172a]">
                  Kuota terpakai
                </span>
                <span className="text-xs font-bold text-[#0f172a] tabular-nums">
                  {usedGbText} GB dari {totalGbText} GB ({percentText}%)
                </span>
              </div>
              <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
                  style={{ width: `${clampedPercent}%` }}
                />
              </div>
              <p className="mt-2 text-[11px] text-[#64748b]">
                Disinkronkan dengan widget kuota pada Sidebar.
              </p>
            </>
          ) : (
            <div>
              <p className="text-xs font-semibold text-[#475569]">
                Kuota tidak tersedia
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#64748b]">
                Hubungkan akun Google Drive untuk membaca pemakaian ruang
                penyimpanan.
              </p>
            </div>
          )}
        </div>
      </div>

      {disconnectModalOpen && (
        <DisconnectDriveModal
          accountLabel={accountEmail ?? 'Akun Google Drive'}
          onClose={() => setDisconnectModalOpen(false)}
          onDisconnected={() => {
            onDisconnected();
            onNotify({
              type: 'success',
              message:
                'Koneksi Google Drive diputuskan. File di Google Drive tidak dihapus.',
            });
          }}
        />
      )}
    </section>
  );
}
