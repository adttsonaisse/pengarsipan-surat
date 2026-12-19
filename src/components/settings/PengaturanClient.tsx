'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Save,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import type { BackupFrequency } from '@/db/schema';
import type {
  DepartmentItem,
  UserItem,
} from '@/lib/admin/users-departments';
import type { BackupJobListResult } from '@/lib/backup/engine';
import type { SystemSettingsDto } from '@/lib/settings/service';
import {
  AiDatePromptCard,
  MAX_AI_DATE_PROMPT_LENGTH,
} from './AiDatePromptCard';
import { BackupRestoreCard } from './BackupRestoreCard';
import {
  GoogleDriveCard,
  type StorageQuotaDto,
} from './GoogleDriveCard';
import {
  parseValidUploadLimitMb,
  UploadLimitCard,
} from './UploadLimitCard';
import { UsersAndDepartmentsPanel } from './UsersAndDepartmentsPanel';

export type PengaturanTab = 'system' | 'users';

export type PengaturanClientProps = {
  currentUserId: string;
  initialTab?: PengaturanTab;
  initialGdriveFeedback?: 'connected' | 'error' | null;
  initialSettings: SystemSettingsDto;
  initialQuota: StorageQuotaDto;
  initialBackups: BackupJobListResult;
  initialUsers: UserItem[];
  initialDepartments: DepartmentItem[];
};

type ToastBanner = {
  type: 'success' | 'error';
  message: string;
};

const BACKUP_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

function getEditableSettingsKey(settings: SystemSettingsDto): string {
  return JSON.stringify([
    settings.maxUploadSizeMb,
    settings.aiDatePrompt,
    settings.autoBackupEnabled,
    settings.backupFrequency,
    settings.backupTime,
  ]);
}

function buildGdriveInitialToast(
  feedback: 'connected' | 'error' | null | undefined
): ToastBanner | null {
  if (feedback === 'connected') {
    return {
      type: 'success',
      message: 'Akun Google Drive berhasil dihubungkan ke folder /e-Arsip.',
    };
  }
  if (feedback === 'error') {
    return {
      type: 'error',
      message: 'Autentikasi Google Drive dibatalkan atau gagal diselesaikan.',
    };
  }
  return null;
}

export function PengaturanClient({
  currentUserId,
  initialTab = 'system',
  initialGdriveFeedback = null,
  initialSettings,
  initialQuota,
  initialBackups,
  initialUsers,
  initialDepartments,
}: PengaturanClientProps) {
  const router = useRouter();

  const [syncedServerProps, setSyncedServerProps] = useState(() => ({
    settings: initialSettings,
    editableKey: getEditableSettingsKey(initialSettings),
    quota: initialQuota,
  }));

  const [activeTab, setActiveTab] = useState<PengaturanTab>(initialTab);
  const [settings, setSettings] = useState<SystemSettingsDto>(initialSettings);
  const [quota, setQuota] = useState<StorageQuotaDto>(initialQuota);

  const [uploadSizeText, setUploadSizeText] = useState(
    String(initialSettings.maxUploadSizeMb)
  );
  const [aiDatePrompt, setAiDatePrompt] = useState(
    initialSettings.aiDatePrompt
  );
  const [autoBackupEnabled, setAutoBackupEnabled] = useState(
    initialSettings.autoBackupEnabled
  );
  const [backupFrequency, setBackupFrequency] = useState<BackupFrequency>(
    initialSettings.backupFrequency
  );
  const [backupTime, setBackupTime] = useState(initialSettings.backupTime);

  const [uploadSizeError, setUploadSizeError] = useState<string | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [backupTimeError, setBackupTimeError] = useState<string | null>(null);

  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [toast, setToast] = useState<ToastBanner | null>(() =>
    buildGdriveInitialToast(initialGdriveFeedback)
  );

  const nextEditableKey = getEditableSettingsKey(initialSettings);
  if (
    syncedServerProps.settings !== initialSettings ||
    syncedServerProps.quota !== initialQuota
  ) {
    const settingsChanged = syncedServerProps.settings !== initialSettings;
    const editableChanged = nextEditableKey !== syncedServerProps.editableKey;
    const quotaChanged = syncedServerProps.quota !== initialQuota;

    setSyncedServerProps({
      settings: initialSettings,
      editableKey: nextEditableKey,
      quota: initialQuota,
    });

    if (settingsChanged) {
      setSettings(initialSettings);
    }

    if (editableChanged) {
      setUploadSizeText(String(initialSettings.maxUploadSizeMb));
      setAiDatePrompt(initialSettings.aiDatePrompt);
      setAutoBackupEnabled(initialSettings.autoBackupEnabled);
      setBackupFrequency(initialSettings.backupFrequency);
      setBackupTime(initialSettings.backupTime);
      setUploadSizeError(null);
      setPromptError(null);
      setBackupTimeError(null);
    }

    if (quotaChanged) {
      setQuota(initialQuota);
    }
  }

  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!initialGdriveFeedback || typeof window === 'undefined') {
      return;
    }
    const url = new URL(window.location.href);
    if (url.searchParams.has('gdrive')) {
      url.searchParams.delete('gdrive');
      const nextUrl = url.searchParams.toString()
        ? `${url.pathname}?${url.searchParams.toString()}`
        : url.pathname;
      window.history.replaceState(null, '', nextUrl);
    }
  }, [initialGdriveFeedback]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  function showToast(nextToast: ToastBanner, durationMs = 6000) {
    setToast(nextToast);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, durationMs);
  }

  function handleTabChange(nextTab: PengaturanTab) {
    if (nextTab === activeTab) {
      return;
    }
    setActiveTab(nextTab);
    if (typeof window !== 'undefined') {
      const nextUrl =
        nextTab === 'users' ? '/pengaturan?tab=users' : '/pengaturan';
      window.history.replaceState(null, '', nextUrl);
    }
  }

  const parsedUploadSize = parseValidUploadLimitMb(uploadSizeText);
  const isScheduleDirty =
    autoBackupEnabled !== settings.autoBackupEnabled ||
    backupFrequency !== settings.backupFrequency ||
    backupTime.trim() !== settings.backupTime;

  const isSystemConfigDirty =
    parsedUploadSize !== settings.maxUploadSizeMb ||
    aiDatePrompt !== settings.aiDatePrompt ||
    isScheduleDirty;

  async function handleSaveSystemSettings() {
    if (isSavingSettings) {
      return;
    }

    let hasError = false;
    const validSize = parseValidUploadLimitMb(uploadSizeText);
    if (validSize === null) {
      setUploadSizeError(
        'Batas ukuran upload harus berupa bilangan bulat antara 1 hingga 100 MB'
      );
      hasError = true;
    } else {
      setUploadSizeError(null);
    }

    const trimmedPrompt = aiDatePrompt.trim();
    if (!trimmedPrompt) {
      setPromptError('Prompt AI wajib diisi');
      hasError = true;
    } else if (trimmedPrompt.length > MAX_AI_DATE_PROMPT_LENGTH) {
      setPromptError('Prompt AI maksimal 1000 karakter');
      hasError = true;
    } else {
      setPromptError(null);
    }

    const trimmedTime = backupTime.trim();
    if (!BACKUP_TIME_REGEX.test(trimmedTime)) {
      setBackupTimeError('Format jam backup harus HH:MM (00:00 - 23:59)');
      hasError = true;
    } else {
      setBackupTimeError(null);
    }

    if (hasError || validSize === null) {
      showToast({
        type: 'error',
        message: 'Periksa kembali nilai pengaturan yang masih belum valid.',
      });
      return;
    }

    setIsSavingSettings(true);

    try {
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          maxUploadSizeMb: validSize,
          aiDatePrompt: trimmedPrompt,
          autoBackupEnabled,
          backupFrequency,
          backupTime: trimmedTime,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        settings?: SystemSettingsDto;
        error?: string;
      } | null;

      if (!response.ok || !payload?.settings) {
        showToast({
          type: 'error',
          message: payload?.error ?? 'Gagal menyimpan pengaturan sistem',
        });
        setIsSavingSettings(false);
        return;
      }

      const saved = payload.settings;
      setSyncedServerProps((prev) => ({
        ...prev,
        editableKey: getEditableSettingsKey(saved),
      }));
      setSettings(saved);
      setUploadSizeText(String(saved.maxUploadSizeMb));
      setAiDatePrompt(saved.aiDatePrompt);
      setAutoBackupEnabled(saved.autoBackupEnabled);
      setBackupFrequency(saved.backupFrequency);
      setBackupTime(saved.backupTime);

      router.refresh();
      showToast({
        type: 'success',
        message: 'Perubahan pengaturan sistem berhasil disimpan.',
      });
    } catch {
      showToast({
        type: 'error',
        message: 'Gagal terhubung ke server saat menyimpan pengaturan.',
      });
    } finally {
      setIsSavingSettings(false);
    }
  }

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0f172a]">
            Pengaturan
          </h1>
          <p className="mt-1 text-sm text-[#64748b]">
            Kelola batas upload, AI pembaca tanggal, integrasi Google Drive,
            backup/restore, serta pengguna &amp; bagian
          </p>
        </div>

        {activeTab === 'system' && (
          <div className="flex flex-wrap items-center gap-3">
            {isSystemConfigDirty && (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800">
                Ada perubahan belum disimpan
              </span>
            )}
            <button
              type="button"
              onClick={handleSaveSystemSettings}
              disabled={isSavingSettings}
              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#4f46e5] px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSavingSettings ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {isSavingSettings ? 'Menyimpan...' : 'Simpan Perubahan'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* Tab Bar */}
      <div
        role="tablist"
        aria-label="Bagian pengaturan"
        className="inline-flex flex-wrap items-center gap-1.5 rounded-2xl border border-[#e2e8f0] bg-white p-1.5 shadow-2xs"
      >
        <button
          type="button"
          role="tab"
          id="pengaturan-tab-system"
          aria-controls="pengaturan-panel-system"
          aria-selected={activeTab === 'system'}
          onClick={() => handleTabChange('system')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'system'
              ? 'bg-[#eef2ff] text-[#4338ca] shadow-2xs'
              : 'text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          <span>Konfigurasi Sistem</span>
        </button>

        <button
          type="button"
          role="tab"
          id="pengaturan-tab-users"
          aria-controls="pengaturan-panel-users"
          aria-selected={activeTab === 'users'}
          onClick={() => handleTabChange('users')}
          className={`inline-flex cursor-pointer items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-colors ${
            activeTab === 'users'
              ? 'bg-[#eef2ff] text-[#4338ca] shadow-2xs'
              : 'text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a]'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          <span>Pengguna &amp; Bagian</span>
        </button>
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

      {activeTab === 'system' ? (
        <div
          role="tabpanel"
          id="pengaturan-panel-system"
          aria-labelledby="pengaturan-tab-system"
          tabIndex={0}
          className="space-y-5"
        >
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <UploadLimitCard
                valueText={uploadSizeText}
                savedValue={settings.maxUploadSizeMb}
                validationError={uploadSizeError}
                disabled={isSavingSettings}
                onChange={(nextText) => {
                  setUploadSizeText(nextText);
                  if (uploadSizeError && parseValidUploadLimitMb(nextText) !== null) {
                    setUploadSizeError(null);
                  }
                }}
              />
            </div>

            <div className="lg:col-span-7">
              <AiDatePromptCard
                prompt={aiDatePrompt}
                defaultPrompt={settings.defaultAiDatePrompt}
                savedPrompt={settings.aiDatePrompt}
                validationError={promptError}
                disabled={isSavingSettings}
                onChange={(nextPrompt) => {
                  setAiDatePrompt(nextPrompt);
                  if (promptError && nextPrompt.trim().length > 0) {
                    setPromptError(null);
                  }
                }}
              />
            </div>
          </div>

          <GoogleDriveCard
            settings={settings}
            quota={quota}
            onQuotaUpdated={(nextQuota) => setQuota(nextQuota)}
            onDisconnected={() => {
              setSettings((prev) => ({
                ...prev,
                gdriveConnected: false,
                gdriveAccountEmail: null,
                gdriveTokenExpiresAt: null,
              }));
              setQuota((prev) =>
                prev.storageDriver === 'GDRIVE'
                  ? {
                      ...prev,
                      connected: false,
                      unavailable: true,
                      accountEmail: null,
                      usedBytes: 0,
                      totalBytes: 0,
                      percent: 0,
                    }
                  : {
                      ...prev,
                      accountEmail: null,
                    }
              );
              router.refresh();
            }}
            onNotify={showToast}
          />

          <BackupRestoreCard
            autoBackupEnabled={autoBackupEnabled}
            backupFrequency={backupFrequency}
            backupTime={backupTime}
            backupTimeError={backupTimeError}
            isScheduleDirty={isScheduleDirty}
            initialBackups={initialBackups}
            disabled={isSavingSettings}
            onAutoBackupEnabledChange={setAutoBackupEnabled}
            onBackupFrequencyChange={setBackupFrequency}
            onBackupTimeChange={(nextTime) => {
              setBackupTime(nextTime);
              if (backupTimeError && BACKUP_TIME_REGEX.test(nextTime.trim())) {
                setBackupTimeError(null);
              }
            }}
            onNotify={showToast}
            onRestored={() => {
              router.refresh();
              showToast({
                type: 'success',
                message:
                  'Database berhasil dipulihkan dari cadangan. Snapshot pra-restore tersimpan otomatis.',
              });
            }}
          />
        </div>
      ) : (
        <div
          role="tabpanel"
          id="pengaturan-panel-users"
          aria-labelledby="pengaturan-tab-users"
          tabIndex={0}
        >
          <UsersAndDepartmentsPanel
            currentUserId={currentUserId}
            initialUsers={initialUsers}
            initialDepartments={initialDepartments}
            onNotify={showToast}
            onDataChanged={() => router.refresh()}
          />
        </div>
      )}
    </div>
  );
}
