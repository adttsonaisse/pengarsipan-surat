'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  ExternalLink,
  FileImage,
  FileText,
  Loader2,
  Pencil,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type {
  OtherDocumentDetail,
  OtherDocumentFileAssetSummary,
} from '@/lib/archive/other-documents';
import { canAccess } from '@/lib/auth/permissions';
import { getDocumentTypeBadgeStyle } from './doc-type-matcher';
import {
  formatFileRatio,
  formatRecordedAtId,
  getFileFormatLabel,
} from './letter-formatters';

export type OtherDocDetailDrawerProps = {
  documentId: string | null;
  open: boolean;
  onClose: () => void;
  onEdit?: (document: OtherDocumentDetail) => void;
  onDeleted?: (documentId: string) => void;
  userRole?: UserRole;
};

type PreviewState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

type DetailFetchState =
  | { status: 'loading' }
  | { status: 'ready'; document: OtherDocumentDetail }
  | { status: 'error'; message: string };

function FilePreviewPanel({
  fileAsset,
  onReload,
}: {
  fileAsset: OtherDocumentFileAssetSummary;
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
        <Loader2
          className="h-5 w-5 animate-spin text-[#4f46e5]"
          aria-hidden="true"
        />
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

function OtherDocDetailDrawerBody({
  documentId,
  onClose,
  onEdit,
  onDeleted,
  userRole,
}: Omit<OtherDocDetailDrawerProps, 'open' | 'documentId'> & {
  documentId: string;
}) {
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

  const effectiveRole = userRole ?? resolvedRole;

  useEffect(() => {
    const controller = new AbortController();

    fetch(`/api/documents/${documentId}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          document?: OtherDocumentDetail;
          error?: string;
        } | null;

        if (!response.ok || !payload?.document) {
          setDetailState({
            status: 'error',
            message: payload?.error ?? 'Gagal memuat detail dokumen',
          });
          return;
        }

        setDetailState({ status: 'ready', document: payload.document });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setDetailState({
          status: 'error',
          message: 'Gagal terhubung ke server saat memuat detail dokumen',
        });
      });

    return () => {
      controller.abort();
    };
  }, [documentId, detailReloadToken]);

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
  }, [confirmDeleteOpen, isDeleting, onClose]);

  async function handleConfirmDelete() {
    if (detailState.status !== 'ready' || isDeleting) {
      return;
    }

    setDeleteError(null);
    setIsDeleting(true);

    try {
      const response = await fetch(`/api/documents/${detailState.document.id}`, {
        method: 'DELETE',
      });
      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setDeleteError(payload?.error ?? 'Gagal menghapus dokumen');
        setIsDeleting(false);
        return;
      }

      setConfirmDeleteOpen(false);
      setIsDeleting(false);
      onDeleted?.(detailState.document.id);
      onClose();
    } catch {
      setDeleteError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsDeleting(false);
    }
  }

  const canWrite =
    effectiveRole !== null && canAccess(effectiveRole, 'documents:write');

  const documentItem =
    detailState.status === 'ready' ? detailState.document : null;
  const ratio = documentItem ? formatFileRatio(documentItem.fileAsset) : null;
  const formatLabel = documentItem
    ? getFileFormatLabel(
        documentItem.fileAsset.mimeType,
        documentItem.fileAsset.originalFilename
      )
    : null;
  const typeBadgeStyle = documentItem
    ? getDocumentTypeBadgeStyle(documentItem.documentType.badgeColor)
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
          aria-labelledby="other-doc-detail-drawer-title"
          className="flex h-full w-full max-w-[540px] flex-col border-l border-[#e2e8f0] bg-white shadow-2xl"
        >
          <div className="shrink-0 border-b border-[#e2e8f0] px-6 py-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                {documentItem && typeBadgeStyle ? (
                  <div className="mb-1.5 flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${typeBadgeStyle.badgeClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${typeBadgeStyle.dotClass}`}
                        aria-hidden="true"
                      />
                      <span>{documentItem.documentType.name}</span>
                    </span>
                  </div>
                ) : (
                  <p className="text-xs font-semibold text-[#64748b]">
                    Detail Dokumen Lain
                  </p>
                )}

                <h2
                  id="other-doc-detail-drawer-title"
                  className="text-base font-bold text-[#0f172a]"
                >
                  {documentItem ? documentItem.title : 'Memuat Detail Dokumen...'}
                </h2>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {documentItem && canWrite && onEdit && (
                  <button
                    type="button"
                    onClick={() => onEdit(documentItem)}
                    aria-label="Edit dokumen"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a]"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Edit</span>
                  </button>
                )}

                {documentItem && canWrite && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDeleteOpen(true);
                    }}
                    aria-label="Hapus dokumen"
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hapus</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup detail dokumen"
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
                    Gagal memuat detail dokumen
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

            {documentItem && typeBadgeStyle && (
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
                        {documentItem.fileAsset.originalFilename}
                      </span>
                    </div>
                    <span className="shrink-0 text-[11px] font-medium text-[#64748b]">
                      {formatLabel} · {ratio?.text}
                    </span>
                  </div>

                  <FilePreviewPanel
                    key={`${documentItem.fileAsset.id}-${previewReloadToken}`}
                    fileAsset={documentItem.fileAsset}
                    onReload={() => setPreviewReloadToken((n) => n + 1)}
                  />
                </div>

                <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e2e8f0] bg-[#f8fafc] p-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Jenis Dokumen
                    </dt>
                    <dd className="mt-1">
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${typeBadgeStyle.badgeClass}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${typeBadgeStyle.dotClass}`}
                          aria-hidden="true"
                        />
                        <span>{documentItem.documentType.name}</span>
                      </span>
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Format &amp; Ukuran
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {formatLabel} · {ratio?.text}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Tanggal rekam
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {formatRecordedAtId(documentItem.recordedAt)}
                    </dd>
                  </div>

                  <div>
                    <dt className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Dicatat oleh
                    </dt>
                    <dd className="mt-1 text-sm font-medium text-[#0f172a]">
                      {documentItem.createdByName || '-'}
                    </dd>
                  </div>
                </dl>

                {documentItem.notes && (
                  <div className="rounded-2xl border border-[#e2e8f0] bg-white p-4">
                    <p className="text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                      Keterangan
                    </p>
                    <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-[#0f172a]">
                      {documentItem.notes}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

          {documentItem && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
              <div className="flex items-center gap-2">
                <a
                  href={`/api/files/${documentItem.fileAsset.id}/preview`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Lihat</span>
                </a>
                <a
                  href={`/api/files/${documentItem.fileAsset.id}/download`}
                  download={documentItem.fileAsset.originalFilename}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#0f172a] transition-colors hover:bg-[#f1f5f9]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download</span>
                </a>
              </div>
            </div>
          )}
        </aside>
      </div>

      {confirmDeleteOpen && documentItem && (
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
            aria-labelledby="delete-other-doc-dialog-title"
            className="w-full max-w-[420px] rounded-2xl border border-[#e2e8f0] bg-white p-6 shadow-xl"
          >
            <h3
              id="delete-other-doc-dialog-title"
              className="text-base font-bold text-[#0f172a]"
            >
              Hapus Dokumen Lain?
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-[#475569]">
              Dokumen{' '}
              <span className="font-semibold text-[#0f172a]">
                {documentItem.title}
              </span>{' '}
              ({documentItem.documentType.name}) akan dihapus dari daftar arsip
              aktif.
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
    </>
  );
}

/**
 * 540px slide-over drawer displaying document preview, metadata, edit/soft-delete actions, and Lihat/Download footer.
 */
export function OtherDocDetailDrawer({
  documentId,
  open,
  onClose,
  onEdit,
  onDeleted,
  userRole,
}: OtherDocDetailDrawerProps) {
  if (!open || !documentId) {
    return null;
  }

  return (
    <OtherDocDetailDrawerBody
      key={documentId}
      documentId={documentId}
      onClose={onClose}
      onEdit={onEdit}
      onDeleted={onDeleted}
      userRole={userRole}
    />
  );
}
