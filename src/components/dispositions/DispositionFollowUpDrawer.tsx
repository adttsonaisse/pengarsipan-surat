'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Loader2,
  RotateCw,
  Send,
  User,
  X,
} from 'lucide-react';
import type { DispositionStatus } from '@/db/schema';
import type { DispositionRecipientDetail } from '@/lib/dispositions/service';
import {
  formatFileRatio,
  formatLetterDateId,
  formatRecordedAtId,
  getDispositionBadgeMeta,
  getFileFormatLabel,
  getTodayJakartaIso,
} from '@/components/archive/letter-formatters';

export type DispositionFollowUpDrawerProps = {
  recipientId: string | null;
  open: boolean;
  onClose: () => void;
  onSaved?: (updated: DispositionRecipientDetail) => void;
  onReloaded?: (fresh: DispositionRecipientDetail) => void;
};

type FetchState =
  | { status: 'loading' }
  | { status: 'ready'; detail: DispositionRecipientDetail }
  | { status: 'error'; message: string };

const STATUS_OPTIONS: ReadonlyArray<{
  value: DispositionStatus;
  label: string;
  activeClass: string;
  dotClass: string;
}> = [
  {
    value: 'BELUM_DIBACA',
    label: 'Belum dibaca',
    activeClass: 'border-rose-300 bg-rose-50 text-rose-700 ring-1 ring-rose-200',
    dotClass: 'bg-rose-500',
  },
  {
    value: 'DIPROSES',
    label: 'Diproses',
    activeClass: 'border-amber-300 bg-amber-50 text-amber-700 ring-1 ring-amber-200',
    dotClass: 'bg-amber-500',
  },
  {
    value: 'SELESAI',
    label: 'Selesai',
    activeClass: 'border-emerald-300 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200',
    dotClass: 'bg-emerald-500',
  },
];

const MAX_FOLLOW_UP_NOTE_LENGTH = 1000;

function DispositionFollowUpDrawerBody({
  recipientId,
  onClose,
  onSaved,
  onReloaded,
}: {
  recipientId: string;
  onClose: () => void;
  onSaved?: (updated: DispositionRecipientDetail) => void;
  onReloaded?: (fresh: DispositionRecipientDetail) => void;
}) {
  const router = useRouter();

  const [fetchState, setFetchState] = useState<FetchState>({
    status: 'loading',
  });
  const [reloadToken, setReloadToken] = useState(0);

  const [status, setStatus] = useState<DispositionStatus>('BELUM_DIBACA');
  const [followUpNote, setFollowUpNote] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isConflictError, setIsConflictError] = useState(false);

  const onReloadedRef = useRef(onReloaded);
  useEffect(() => {
    onReloadedRef.current = onReloaded;
  }, [onReloaded]);

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/dispositions/${recipientId}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          disposition?: DispositionRecipientDetail;
          error?: string;
        } | null;

        if (!response.ok || !payload?.disposition) {
          setFetchState({
            status: 'error',
            message: payload?.error ?? 'Gagal memuat detail disposisi',
          });
          return;
        }

        const loaded = payload.disposition;
        setFetchState({ status: 'ready', detail: loaded });
        setStatus(loaded.status);
        setFollowUpNote(loaded.followUpNote ?? '');
        setSaveError(null);
        setIsConflictError(false);

        if (reloadToken > 0) {
          onReloadedRef.current?.(loaded);
        }
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setFetchState({
          status: 'error',
          message: 'Gagal terhubung ke server saat memuat detail disposisi',
        });
      });

    return () => {
      controller.abort();
    };
  }, [recipientId, reloadToken]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      if (!isSaving) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSaving, onClose]);

  function handleReloadData() {
    setSaveError(null);
    setIsConflictError(false);
    setFetchState({ status: 'loading' });
    setReloadToken((n) => n + 1);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fetchState.status !== 'ready' || isSaving) {
      return;
    }

    setSaveError(null);
    setIsConflictError(false);
    setIsSaving(true);

    try {
      const trimmedNote = followUpNote.trim();
      const response = await fetch(`/api/dispositions/${recipientId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status,
          followUpNote: trimmedNote.length > 0 ? trimmedNote : null,
          expectedVersion: fetchState.detail.version,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        disposition?: DispositionRecipientDetail;
        error?: string;
      } | null;

      if (response.status === 409) {
        setIsConflictError(true);
        setSaveError(
          payload?.error ??
            'Status disposisi telah diperbarui pengguna lain, silakan muat ulang'
        );
        setIsSaving(false);
        return;
      }

      if (!response.ok || !payload?.disposition) {
        setSaveError(payload?.error ?? 'Gagal menyimpan tindak lanjut disposisi');
        setIsSaving(false);
        return;
      }

      window.dispatchEvent(new CustomEvent('earsip:dispositions-refresh'));
      router.refresh();
      onSaved?.(payload.disposition);
      onClose();
    } catch {
      setSaveError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSaving(false);
    }
  }

  const detail = fetchState.status === 'ready' ? fetchState.detail : null;
  const formatLabel = detail
    ? getFileFormatLabel(
        detail.letter.fileAsset.mimeType,
        detail.letter.fileAsset.originalFilename
      )
    : null;
  const ratio = detail ? formatFileRatio(detail.letter.fileAsset) : null;
  const currentBadge = detail ? getDispositionBadgeMeta(detail.status) : null;
  const todayIso = getTodayJakartaIso();
  const isOverdue = Boolean(
    detail?.dueDate &&
      detail.status !== 'SELESAI' &&
      detail.dueDate < todayIso
  );

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="disposition-followup-drawer-title"
        className="flex h-full w-full max-w-[540px] flex-col border-l border-[#e2e8f0] bg-white shadow-2xl"
      >
        <div className="shrink-0 border-b border-[#e2e8f0] px-6 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              {detail ? (
                <div className="mb-1.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    Surat Masuk
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#64748b]">
                    No. {detail.letter.letterNumber}
                  </span>
                  {currentBadge && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${currentBadge.badgeClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${currentBadge.dotClass}`}
                        aria-hidden="true"
                      />
                      {currentBadge.label}
                    </span>
                  )}
                </div>
              ) : (
                <p className="text-xs font-semibold text-[#64748b]">
                  Tindak Lanjut Disposisi
                </p>
              )}

              <h2
                id="disposition-followup-drawer-title"
                className="text-base font-bold text-[#0f172a]"
              >
                {detail ? detail.letter.title : 'Memuat Detail Disposisi...'}
              </h2>
            </div>

            <button
              type="button"
              onClick={() => {
                if (!isSaving) {
                  onClose();
                }
              }}
              disabled={isSaving}
              aria-label="Tutup panel tindak lanjut disposisi"
              className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {fetchState.status === 'loading' && (
              <div className="space-y-4">
                <div className="h-24 w-full animate-pulse rounded-2xl bg-[#f1f5f9]" />
                <div className="h-36 w-full animate-pulse rounded-2xl bg-[#f8fafc]" />
                <div className="h-44 w-full animate-pulse rounded-2xl bg-[#f8fafc]" />
              </div>
            )}

            {fetchState.status === 'error' && (
              <div
                role="alert"
                className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 px-6 py-10 text-center"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#0f172a]">
                    Gagal memuat detail disposisi
                  </p>
                  <p className="mt-1 text-xs text-rose-700">
                    {fetchState.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReloadData}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Muat ulang</span>
                </button>
              </div>
            )}

            {detail && (
              <>
                <div className="rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-[#4f46e5] ring-1 ring-[#e2e8f0]">
                        {formatLabel === 'PDF' ? (
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <FileImage className="h-4 w-4 text-sky-600" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[#0f172a]">
                          {detail.letter.fileAsset.originalFilename}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748b]">
                          {formatLabel} · {ratio?.text}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <a
                        href={`/api/files/${detail.letter.fileAsset.id}/preview`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Lihat</span>
                      </a>
                      <a
                        href={`/api/files/${detail.letter.fileAsset.id}/download`}
                        download={detail.letter.fileAsset.originalFilename}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                      >
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Download</span>
                      </a>
                    </div>
                  </div>

                  <dl className="mt-4 grid grid-cols-1 gap-3 border-t border-[#e2e8f0] pt-3.5 sm:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Pengirim Surat
                      </dt>
                      <dd className="mt-0.5 text-xs font-semibold text-[#0f172a]">
                        {detail.letter.senderOrRecipient}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Kategori &amp; Tgl. Surat
                      </dt>
                      <dd className="mt-0.5 text-xs font-medium text-[#0f172a]">
                        {detail.letter.categoryName} ·{' '}
                        {formatLetterDateId(detail.letter.letterDate)}
                      </dd>
                    </div>
                  </dl>
                </div>

                <div className="space-y-3 rounded-2xl border border-[#e2e8f0] bg-white p-4">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0f172a]">
                    <Send
                      className="h-3.5 w-3.5 text-[#4f46e5]"
                      aria-hidden="true"
                    />
                    <span>Informasi Disposisi</span>
                  </div>

                  <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Pengirim Disposisi
                      </dt>
                      <dd className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
                        <User
                          className="h-3.5 w-3.5 text-[#64748b]"
                          aria-hidden="true"
                        />
                        <span>{detail.senderName}</span>
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Penerima / Bagian
                      </dt>
                      <dd className="mt-1 text-xs font-semibold text-[#0f172a]">
                        {detail.departmentName}
                        <span className="block font-normal text-[#64748b]">
                          PIC: {detail.departmentPicName}
                        </span>
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Dikirim Pada
                      </dt>
                      <dd className="mt-1 flex items-center gap-1.5 text-xs text-[#475569]">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatRecordedAtId(detail.createdAt)}</span>
                      </dd>
                    </div>

                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Batas Waktu
                      </dt>
                      <dd
                        className={`mt-1 flex items-center gap-1.5 text-xs font-medium ${
                          isOverdue ? 'text-rose-700' : 'text-[#0f172a]'
                        }`}
                      >
                        <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {detail.dueDate
                            ? formatLetterDateId(detail.dueDate)
                            : 'Tidak ditentukan'}
                        </span>
                        {isOverdue && (
                          <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            Terlewat
                          </span>
                        )}
                      </dd>
                    </div>
                  </dl>

                  <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
                    <p className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Instruksi Disposisi
                    </p>
                    <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-[#0f172a]">
                      {detail.instruction}
                    </p>
                  </div>

                  {(detail.readAt || detail.completedAt) && (
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[#64748b]">
                      {detail.readAt && (
                        <span>
                          Ditindaklanjuti: {formatRecordedAtId(detail.readAt)}
                        </span>
                      )}
                      {detail.completedAt && (
                        <span>
                          Selesai: {formatRecordedAtId(detail.completedAt)}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-4 rounded-2xl border border-[#e2e8f0] bg-white p-4">
                  <fieldset>
                    <legend className="mb-2 text-xs font-bold text-[#0f172a]">
                      Status Tindak Lanjut
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      {STATUS_OPTIONS.map((option) => {
                        const isSelected = status === option.value;
                        return (
                          <button
                            key={option.value}
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setStatus(option.value);
                              if (saveError && !isConflictError) {
                                setSaveError(null);
                              }
                            }}
                            aria-pressed={isSelected}
                            className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                              isSelected
                                ? option.activeClass
                                : 'border-[#e2e8f0] bg-white text-[#475569] hover:bg-[#f8fafc] hover:text-[#0f172a]'
                            }`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${option.dotClass}`}
                              aria-hidden="true"
                            />
                            <span>{option.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <label
                        htmlFor="disposition-followup-note"
                        className="text-xs font-semibold text-[#0f172a]"
                      >
                        Catatan Tindak Lanjut{' '}
                        <span className="font-normal text-[#64748b]">
                          (opsional)
                        </span>
                      </label>
                      <span className="text-[11px] font-medium text-[#64748b] tabular-nums">
                        {followUpNote.length}/{MAX_FOLLOW_UP_NOTE_LENGTH}
                      </span>
                    </div>
                    <textarea
                      id="disposition-followup-note"
                      rows={4}
                      maxLength={MAX_FOLLOW_UP_NOTE_LENGTH}
                      value={followUpNote}
                      onChange={(event) => {
                        setFollowUpNote(
                          event.target.value.slice(0, MAX_FOLLOW_UP_NOTE_LENGTH)
                        );
                        if (saveError && !isConflictError) {
                          setSaveError(null);
                        }
                      }}
                      disabled={isSaving}
                      placeholder="Tuliskan ringkasan hasil koordinasi, langkah tindak lanjut, atau catatan penyelesaian..."
                      className="w-full resize-none rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc]"
                    />
                  </div>

                  {saveError && (
                    <div
                      role="alert"
                      className={`rounded-xl border px-3.5 py-3 text-xs ${
                        isConflictError
                          ? 'border-amber-200 bg-amber-50 text-amber-900'
                          : 'border-rose-200 bg-rose-50 text-rose-700'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 h-4 w-4 shrink-0"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="font-medium">{saveError}</p>
                          {isConflictError && (
                            <button
                              type="button"
                              onClick={handleReloadData}
                              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-2xs transition-colors hover:bg-amber-100/60"
                            >
                              <RotateCw
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>Muat ulang data</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          {detail && (
            <div className="flex shrink-0 items-center justify-between gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
              <span className="text-[11px] font-medium text-[#64748b]">
                Versi data v{detail.version}
              </span>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving}
                  className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {isSaving ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isSaving ? 'Menyimpan...' : 'Simpan Tindak Lanjut'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </form>
      </aside>
    </div>
  );
}

/**
 * 540px right-hand drawer showing disposition letter info, preview/download links,
 * status selector, follow-up note textarea, and optimistic-version conflict handling (`FR-015`, `OQ-02`).
 */
export function DispositionFollowUpDrawer({
  recipientId,
  open,
  onClose,
  onSaved,
  onReloaded,
}: DispositionFollowUpDrawerProps) {
  if (!open || !recipientId) {
    return null;
  }

  return (
    <DispositionFollowUpDrawerBody
      key={recipientId}
      recipientId={recipientId}
      onClose={onClose}
      onSaved={onSaved}
      onReloaded={onReloaded}
    />
  );
}
