'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Loader2,
  Pencil,
  RotateCw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type {
  LetterDetail,
  LetterFileAssetSummary,
} from '@/lib/archive/letters';
import { canAccess } from '@/lib/auth/permissions';
import { DispositionModal } from '@/components/dispositions/DispositionModal';
import {
  formatFileRatio,
  formatLetterDateId,
  formatRecordedAtId,
  getDispositionBadgeMeta,
  getFileFormatLabel,
} from './letter-formatters';

export type LetterDetailDrawerProps = {
  letterId: string | null;
  open: boolean;
  onClose: () => void;
  onEdit?: (letter: LetterDetail) => void;
  onDeleted?: (letterId: string) => void;
  onOpenDisposition?: (letter: LetterDetail) => void;
  onDispositionSent?: () => void;
  userRole?: UserRole;
};

type PreviewState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

type DetailFetchState =
  | { status: 'loading' }
  | { status: 'ready'; letter: LetterDetail }
  | { status: 'error'; message: string };

function FilePreviewPanel({
  fileAsset,
  onReload,
}: {
  fileAsset: LetterFileAssetSummary;
  onReload: () => void;
}) {
  const [previewState, setPreviewState] = useState<PreviewState>({
    status: 'loading',
  });

  const formatLabel = getFileFormatLabel(
    fileAsset.mimeType,
    fileAsset.originalFilename
  );

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | null = null;

    fetch(`/api/files/${fileAsset.id}/preview`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          const payload = (await response.json().catch(() => null)) as {
            error?: string;
          } | null;
          setPreviewState({
            status: 'error',
            message:
              payload?.error ?? 'File tidak ditemukan atau gagal dimuat',
          });
          return;
        }

        const blob = await response.blob();
        if (controller.signal.aborted) {
          return;
        }

        objectUrl = URL.createObjectURL(blob);
        setPreviewState({ status: 'ready', url: objectUrl });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setPreviewState({
          status: 'error',
          message: 'Gagal mengambil pratinjau dokumen dari penyimpanan',
        });
      });

    return () => {
      controller.abort();
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [fileAsset.id]);

  if (previewState.status === 'loading') {
    return (
      <div className="flex h-[320px] flex-col items-center justify-center gap-2 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] text-xs font-medium text-[#64748b]">
        <Loader2 className="h-5 w-5 animate-spin text-[#4f46e5]" aria-hidden="true" />
        <span>Memuat pratinjau dokumen...</span>
      </div>
    );
  }

  if (previewState.status === 'error') {
    return (
      <div
        role="alert"
        className="flex h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-rose-200 bg-rose-50/50 px-6 text-center"
      >
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
        </div>
        <div>
          <p className="text-sm font-semibold text-[#0f172a]">
            Pratinjau tidak dapat ditampilkan
          </p>
          <p className="mt-1 text-xs text-rose-700">{previewState.message}</p>
        </div>
        <button
          type="button"
          onClick={onReload}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] shadow-2xs transition-colors hover:bg-[#f8fafc]"
        >
          <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Muat ulang</span>
        </button>
      </div>
    );
  }

  if (formatLabel === 'PDF') {
    return (
      <iframe
        src={previewState.url}
        title={`Pratinjau ${fileAsset.originalFilename}`}
        className="h-[340px] w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc]"
      />
    );
  }

  return (
    <div className="flex max-h-[340px] items-center justify-center overflow-hidden rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={previewState.url}
        alt={`Pratinjau ${fileAsset.originalFilename}`}
        onError={() =>
          setPreviewState({
            status: 'error',
            message: 'Gambar pratinjau rusak atau tidak dapat ditampilkan',
          })
        }
        className="max-h-[320px] w-auto rounded-lg object-contain"
      />
    </div>
  );
}

function LetterDetailDrawerBody({
  letterId,
  onClose,
  onEdit,
  onDeleted,
  onOpenDisposition,
  onDispositionSent,
  userRole,
}: Omit<LetterDetailDrawerProps, 'open' | 'letterId'> & { letterId: string }) {
  const [detailState, setDetailState] = useState<DetailFetchState>({
    status: 'loading',
  });
  const [resolvedRole, setResolvedRole] = useState<UserRole | null>(
    userRole ?? null
  );
  const [detailReloadToken, setDetailReloadToken] = useState(0);
  const [previewReloadToken, setPreviewReloadToken] = useState(0);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [dispositionModalOpen, setDispositionModalOpen] = useState(false);
  const [dispositionSentBanner, setDispositionSentBanner] = useState(false);

  const effectiveRole = userRole ?? resolvedRole;

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/letters/${letterId}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          letter?: LetterDetail;
          error?: string;
        } | null;

        if (!response.ok || !payload?.letter) {
          setDetailState({
            status: 'error',
            message: payload?.error ?? 'Gagal memuat detail arsip surat',
          });
          return;
        }

        setDetailState({ status: 'ready', letter: payload.letter });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setDetailState({
          status: 'error',
          message: 'Gagal terhubung ke server saat memuat detail surat',
        });
      });

    return () => {
      controller.abort();
    };
  }, [letterId, detailReloadToken]);

  useEffect(() => {
    if (userRole !== undefined) {
      return;
    }

    const controller = new AbortController();
    fetch('/api/auth/me', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          return;
        }
        const payload = (await res.json().catch(() => null)) as {
          user?: { role?: UserRole };
        } | null;
        if (payload?.user?.role) {
          setResolvedRole(payload.user.role);
        }
      })
      .catch(() => {});

    return () => {
      controller.abort();
    };
  }, [userRole]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }
      if (dispositionModalOpen) {
        return;
      }
      event.preventDefault();
      if (confirmDeleteOpen) {
        if (!isDeleting) {
          setConfirmDeleteOpen(false);
        }
        return;
      }
      onClose();
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [confirmDeleteOpen, dispositionModalOpen, isDeleting, onClose]);

  async function handleConfirmDelete() {
    if (detailState.status !== 'ready' || isDeleting) {
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);

    try {
      const response = await fetch(`/api/letters/${detailState.letter.id}`, {
        method: 'DELETE',
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setDeleteError(payload?.error ?? 'Gagal menghapus arsip surat');
        setIsDeleting(false);
        return;
      }

      setConfirmDeleteOpen(false);
      setIsDeleting(false);
      onDeleted?.(detailState.letter.id);
      onClose();
    } catch {
      setDeleteError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsDeleting(false);
    }
  }

  const canWrite =
    effectiveRole !== null && canAccess(effectiveRole, 'letters:write');
  const canCreateDisposition =
    effectiveRole !== null && canAccess(effectiveRole, 'dispositions:create');

  const letter = detailState.status === 'ready' ? detailState.letter : null;
  const ratio = letter ? formatFileRatio(letter.fileAsset) : null;
  const formatLabel = letter
    ? getFileFormatLabel(
        letter.fileAsset.mimeType,
        letter.fileAsset.originalFilename
      )
    : null;
  const dispositionBadge = letter
    ? getDispositionBadgeMeta(letter.dispositionStatus)
    : null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
        onClick={(event) => {
          if (event.target === event.currentTarget && !isDeleting) {
            onClose();
          }
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="letter-detail-drawer-title"
          className="flex h-full w-full max-w-[540px] flex-col border-l border-[#e2e8f0] bg-white shadow-2xl"
        >
          <div className="shrink-0 border-b border-[#e2e8f0] px-6 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {letter ? (
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        letter.letterType === 'MASUK'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                          : 'border-sky-200 bg-sky-50 text-sky-700'
                      }`}
                    >
                      {letter.letterType === 'MASUK'
                        ? 'Surat Masuk'
                        : 'Surat Keluar'}
                    </span>
                    <span className="truncate text-xs font-semibold text-[#64748b]">
                      No. {letter.letterNumber}
                    </span>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-[#64748b]">
                    Detail Arsip Surat
                  </p>
                )}

                <h2
                  id="letter-detail-drawer-title"
                  className="text-base font-bold text-[#0f172a]"
                >
                  {letter ? letter.title : 'Memuat Detail Surat...'}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {letter && canWrite && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(letter)}
                    aria-label="Edit surat"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}

                {letter && canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDeleteOpen(true);
                    }}
                    aria-label="Hapus surat"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup detail surat"
                  className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {detailState.status === 'loading' && (
              <div className="space-y-4">
                <div className="h-[320px] w-full animate-pulse rounded-xl bg-[#f1f5f9]" />
                <div className="grid grid-cols-2 gap-3">
                  {Array.from({ length: 4 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="h-14 animate-pulse rounded-xl bg-[#f8fafc]"
                    />
                  ))}
                </div>
              </div>
            )}

            {detailState.status === 'error' && (
              <div
                role="alert"
                className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-200 bg-rose-50/50 px-6 py-10 text-center"
              >
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-rose-100 text-rose-600">
                  <AlertCircle className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#0f172a]">
                    Gagal memuat detail surat
                  </p>
                  <p className="mt-1 text-xs text-rose-700">
                    {detailState.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDetailState({ status: 'loading' });
                    setDetailReloadToken((n) => n + 1);
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
                >
                  <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Muat ulang</span>
                </button>
              </div>
            )}

            {letter && (
              <>
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      {formatLabel === 'PDF' ? (
                        <FileText
                          className="h-4 w-4 shrink-0 text-[#4f46e5]"
                          aria-hidden="true"
                        />
                      ) : (
                        <FileImage
                          className="h-4 w-4 shrink-0 text-sky-600"
                          aria-hidden="true"
                        />
                      )}
                      <span className="truncate font-semibold text-[#0f172a]">
                        {letter.fileAsset.originalFilename}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-[#64748b]">
                      {formatLabel} · {ratio?.text}
                    </span>
                  </div>

                  <FilePreviewPanel
                    key={`${letter.fileAsset.id}-${previewReloadToken}`}
                    fileAsset={letter.fileAsset}
                    onReload={() => setPreviewReloadToken((n) => n + 1)}
                  />
                </div>

                <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Kategori
                    </dt>
                    <dd className="mt-1">
                      <span className="inline-flex items-center rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2.5 py-0.5 text-xs font-semibold text-[#4338ca]">
                        {letter.categoryName}
                      </span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      {letter.letterType === 'KELUAR'
                        ? 'Tujuan / Penerima'
                        : 'Pengirim'}
                    </dt>
                    <dd className="mt-1 text-sm font-semibold text-[#0f172a]">
                      {letter.senderOrRecipient}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Tanggal surat
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {formatLetterDateId(letter.letterDate)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Tanggal rekam
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {formatRecordedAtId(letter.recordedAt)}
                    </dd>
                  </div>

                  {letter.letterType === 'MASUK' && dispositionBadge && (
                    <div>
                      <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                        Status Disposisi
                      </dt>
                      <dd className="mt-1">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${dispositionBadge.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${dispositionBadge.dotClass}`}
                            aria-hidden="true"
                          />
                          {dispositionBadge.label}
                        </span>
                      </dd>
                    </div>
                  )}

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Dicatat oleh
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {letter.createdByName || '-'}
                    </dd>
                  </div>
                </dl>

                {letter.notes && (
                  <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Keterangan
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-[#0f172a]">
                      {letter.notes}
                    </p>
                  </div>
                )}

                {dispositionSentBanner && (
                  <div
                    role="status"
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800"
                  >
                    <div className="flex items-center gap-2">
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                      <span>
                        Disposisi berhasil dikirim dan notifikasi telah diteruskan ke bagian penerima.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDispositionSentBanner(false)}
                      aria-label="Tutup pemberitahuan disposisi"
                      className="cursor-pointer rounded p-0.5 text-emerald-700 hover:bg-white/60"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {letter && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
              <div className="flex items-center gap-2">
                <a
                  href={`/api/files/${letter.fileAsset.id}/preview`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lihat</span>
                </a>
                <a
                  href={`/api/files/${letter.fileAsset.id}/download`}
                  download={letter.fileAsset.originalFilename}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </a>
              </div>

              {letter.letterType === 'MASUK' && canCreateDisposition && (
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenDisposition) {
                      onOpenDisposition(letter);
                    } else {
                      setDispositionSentBanner(false);
                      setDispositionModalOpen(true);
                    }
                  }}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Disposisi</span>
                </button>
              )}
            </div>
          )}
        </aside>
      </div>

      {confirmDeleteOpen && letter && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isDeleting) {
              setConfirmDeleteOpen(false);
            }
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-letter-dialog-title"
            className="w-full max-w-[420px] rounded-2xl border border-[#e2e8f0] bg-white p-6 shadow-xl"
          >
            <h3
              id="delete-letter-dialog-title"
              className="text-base font-bold text-[#0f172a]"
            >
              Hapus Arsip Surat?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#475569]">
              Surat{' '}
              <span className="font-semibold text-[#0f172a]">
                {letter.title}
              </span>{' '}
              ({letter.letterNumber}) akan dihapus dari daftar arsip aktif.
            </p>

            {deleteError && (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                disabled={isDeleting}
                className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isDeleting && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span>{isDeleting ? 'Menghapus...' : 'Ya, Hapus'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      <DispositionModal
        open={dispositionModalOpen && letter !== null}
        letter={
          letter
            ? {
                id: letter.id,
                letterNumber: letter.letterNumber,
                title: letter.title,
              }
            : null
        }
        onClose={() => setDispositionModalOpen(false)}
        onSent={() => {
          setDispositionSentBanner(true);
          setDetailReloadToken((n) => n + 1);
          onDispositionSent?.();
        }}
      />
    </>
  );
}

/**
 * 540px right-hand drawer showing letter metadata, inline PDF/JPG preview with retry fallback,
 * edit/soft-delete actions for authorized roles, and Masuk-only Disposisi CTA.
 */
export function LetterDetailDrawer({
  letterId,
  open,
  onClose,
  onEdit,
  onDeleted,
  onOpenDisposition,
  onDispositionSent,
  userRole,
}: LetterDetailDrawerProps) {
  if (!open || !letterId) {
    return null;
  }

  return (
    <LetterDetailDrawerBody
      key={letterId}
      letterId={letterId}
      onClose={onClose}
      onEdit={onEdit}
      onDeleted={onDeleted}
      onOpenDisposition={onOpenDisposition}
      onDispositionSent={onDispositionSent}
      userRole={userRole}
    />
  );
}
