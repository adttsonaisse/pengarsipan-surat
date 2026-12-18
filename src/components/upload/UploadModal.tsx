'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  FileImage,
  FileText,
  Loader2,
  RotateCw,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  summarizeUploadBatch,
  type UploadedFileAsset,
  type UploadItemStatus,
} from './batch-summary';
import { upload as uploadToBlob } from '@vercel/blob/client';
import { useUploadModal } from './UploadModalContext';
import {
  IS_BLOB_UPLOAD,
  PDF_COMPRESSION_ENABLED,
  PDF_COMPRESSION_NOTE,
} from './upload-config';

type UploadErrorCode =
  | 'INVALID_FORMAT'
  | 'FILE_TOO_LARGE'
  | 'SESSION_EXPIRED'
  | 'UPLOAD_FAILED';

type QueueEntry = {
  localId: string;
  file: File;
  filename: string;
  sizeBytes: number;
  isPdf: boolean;
  status: UploadItemStatus;
  progress: number;
  errorMessage?: string;
  errorCode?: UploadErrorCode;
  retryable: boolean;
  fileAsset?: UploadedFileAsset;
};

type QueuedUploadTask = {
  localId: string;
  file: File;
  isPdf: boolean;
};

type UploadDestination = 'surat' | 'dokumen';

const MAX_CONCURRENT_UPLOADS = 2;
const BYTES_PER_MB = 1024 * 1024;
const PROGRESS_INTERVAL_MS = 240;

const formatSizeId = (bytes: number): string => {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < BYTES_PER_MB) {
    const kb = Math.round(bytes / 1024);
    return `${kb} KB`;
  }
  const mb = bytes / BYTES_PER_MB;
  const formatted = new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(mb);
  return `${formatted} MB`;
};

function preValidateClientFile(
  file: File,
  maxUploadSizeMb: number
):
  | { ok: true; isPdf: boolean }
  | {
      ok: false;
      code: 'INVALID_FORMAT' | 'FILE_TOO_LARGE';
      message: string;
      isPdf: boolean;
      retryable: boolean;
    } {
  const name = file.name.trim();
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx).toLowerCase() : '';
  const mime = (file.type || '').toLowerCase();

  const isPdf = ext === '.pdf' && (mime === '' || mime === 'application/pdf');
  const isJpg =
    (ext === '.jpg' || ext === '.jpeg') &&
    (mime === '' || mime === 'image/jpeg' || mime === 'image/pjpeg');

  if (!isPdf && !isJpg) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'Format tidak didukung, hanya PDF atau JPG',
      isPdf: false,
      retryable: false,
    };
  }

  const maxBytes = maxUploadSizeMb * BYTES_PER_MB;
  if (file.size > maxBytes) {
    return {
      ok: false,
      code: 'FILE_TOO_LARGE',
      message: `Ukuran terlalu besar, maks. ${maxUploadSizeMb} MB`,
      isPdf,
      retryable: true,
    };
  }

  return { ok: true, isPdf };
}

export function UploadModal() {
  const router = useRouter();
  const {
    isOpen,
    closeUploadModal,
    setUploadedQueue,
    maxUploadSizeMb,
  } = useUploadModal();

  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [destination, setDestination] = useState<UploadDestination>('surat');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingQueueRef = useRef<QueuedUploadTask[]>([]);
  const activeControllersRef = useRef<Map<string, AbortController>>(new Map());
  const activeIntervalsRef = useRef<Map<string, number>>(new Map());

  const clearEntryTimers = useCallback((localId: string) => {
    const intervalId = activeIntervalsRef.current.get(localId);
    if (intervalId !== undefined) {
      window.clearInterval(intervalId);
      activeIntervalsRef.current.delete(localId);
    }
  }, []);

  const abortAllActive = useCallback(() => {
    pendingQueueRef.current = [];
    for (const controller of activeControllersRef.current.values()) {
      controller.abort();
    }
    activeControllersRef.current.clear();
    for (const intervalId of activeIntervalsRef.current.values()) {
      window.clearInterval(intervalId);
    }
    activeIntervalsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      abortAllActive();
    };
  }, [abortAllActive]);

  const pumpQueueRef = useRef<() => void>(() => {});

  const processUploadTask = useCallback(
    async (task: QueuedUploadTask) => {
      const { localId, file, isPdf } = task;
      const controller = new AbortController();
      activeControllersRef.current.set(localId, controller);

      // With Blob transport the browser first uploads the raw file (real progress), then the
      // server ingests it. Compression only shows when it actually runs on the server.
      const showCompressing = isPdf && PDF_COMPRESSION_ENABLED;
      const initialStatus: UploadItemStatus =
        showCompressing && !IS_BLOB_UPLOAD ? 'compressing' : 'uploading';
      const startProgress = IS_BLOB_UPLOAD ? 2 : showCompressing ? 14 : 28;
      const maxSimulated = IS_BLOB_UPLOAD ? 92 : showCompressing ? 90 : 88;

      setEntries((prev) =>
        prev.map((item) =>
          item.localId === localId
            ? {
                ...item,
                status: initialStatus,
                progress: startProgress,
                errorMessage: undefined,
                errorCode: undefined,
              }
            : item
        )
      );

      const startSimulatedProgress = () => {
        const intervalId = window.setInterval(() => {
          setEntries((prev) =>
            prev.map((item) => {
              if (item.localId !== localId) {
                return item;
              }
              if (item.progress >= maxSimulated) {
                return item;
              }
              const step = Math.max(
                1,
                Math.round((maxSimulated + 2 - item.progress) * 0.14)
              );
              return {
                ...item,
                progress: Math.min(maxSimulated, item.progress + step),
              };
            })
          );
        }, PROGRESS_INTERVAL_MS);
        activeIntervalsRef.current.set(localId, intervalId);
      };

      try {
        let response: Response;
        if (IS_BLOB_UPLOAD) {
          // Browser → Vercel Blob directly (bypasses the 4.5 MB function body limit); the server
          // then fetches, validates, stores and deletes the blob.
          const blob = await uploadToBlob(`uploads/${file.name}`, file, {
            access: 'public',
            handleUploadUrl: '/api/uploads/blob-token',
            contentType: file.type,
            abortSignal: controller.signal,
            onUploadProgress: ({ percentage }) => {
              const mapped = 2 + Math.round(percentage * 0.68);
              setEntries((prev) =>
                prev.map((item) =>
                  item.localId === localId
                    ? { ...item, progress: Math.max(item.progress, mapped) }
                    : item
                )
              );
            },
          });
          setEntries((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: showCompressing ? 'compressing' : 'uploading',
                    progress: Math.max(item.progress, 72),
                  }
                : item
            )
          );
          startSimulatedProgress();
          response = await fetch('/api/uploads', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              blobUrl: blob.url,
              originalFilename: file.name,
            }),
            signal: controller.signal,
          });
        } else {
          startSimulatedProgress();
          const formData = new FormData();
          formData.append('file', file);
          response = await fetch('/api/uploads', {
            method: 'POST',
            body: formData,
            signal: controller.signal,
          });
        }

        const payload = (await response.json().catch(() => null)) as {
          fileAsset?: UploadedFileAsset;
          error?: string;
          code?: string;
        } | null;

        clearEntryTimers(localId);

        if (response.ok && payload?.fileAsset) {
          const uploadedAsset = payload.fileAsset;
          setEntries((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: 'success',
                    progress: 100,
                    fileAsset: uploadedAsset,
                    errorMessage: undefined,
                    errorCode: undefined,
                  }
                : item
            )
          );
          window.dispatchEvent(new Event('earsip:quota-refresh'));
          return;
        }

        if (response.status === 401) {
          setEntries((prev) =>
            prev.map((item) =>
              item.localId === localId
                ? {
                    ...item,
                    status: 'error',
                    progress: 0,
                    errorCode: 'SESSION_EXPIRED',
                    errorMessage:
                      'Sesi Anda telah berakhir, silakan masuk kembali',
                    retryable: false,
                  }
                : item
            )
          );
          return;
        }

        const isFormatError = payload?.code === 'INVALID_FORMAT';
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: 'error',
                  progress: 0,
                  errorCode: isFormatError ? 'INVALID_FORMAT' : 'UPLOAD_FAILED',
                  errorMessage:
                    payload?.error ?? 'Gagal mengunggah file ke Google Drive',
                  retryable: !isFormatError,
                }
              : item
          )
        );
      } catch (error) {
        clearEntryTimers(localId);
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === localId
              ? {
                  ...item,
                  status: 'error',
                  progress: 0,
                  errorCode: 'UPLOAD_FAILED',
                  errorMessage:
                    'Gagal terhubung ke server saat mengunggah file',
                  retryable: true,
                }
              : item
          )
        );
      } finally {
        clearEntryTimers(localId);
        activeControllersRef.current.delete(localId);
        pumpQueueRef.current();
      }
    },
    [clearEntryTimers]
  );

  const pumpQueue = useCallback(() => {
    while (
      activeControllersRef.current.size < MAX_CONCURRENT_UPLOADS &&
      pendingQueueRef.current.length > 0
    ) {
      const nextTask = pendingQueueRef.current.shift();
      if (nextTask) {
        void processUploadTask(nextTask);
      }
    }
  }, [processUploadTask]);

  useEffect(() => {
    pumpQueueRef.current = pumpQueue;
  }, [pumpQueue]);

  const enqueueFiles = useCallback(
    (fileList: FileList | File[]) => {
      const incoming = Array.from(fileList);
      if (incoming.length === 0) {
        return;
      }

      const newEntries: QueueEntry[] = [];
      const tasksToRun: QueuedUploadTask[] = [];

      for (const file of incoming) {
        const localId = crypto.randomUUID();
        const check = preValidateClientFile(file, maxUploadSizeMb);

        if (!check.ok) {
          newEntries.push({
            localId,
            file,
            filename: file.name,
            sizeBytes: file.size,
            isPdf: check.isPdf,
            status: 'error',
            progress: 0,
            errorCode: check.code,
            errorMessage: check.message,
            retryable: check.retryable,
          });
          continue;
        }

        newEntries.push({
          localId,
          file,
          filename: file.name,
          sizeBytes: file.size,
          isPdf: check.isPdf,
          status: 'selected',
          progress: 0,
          retryable: true,
        });
        tasksToRun.push({ localId, file, isPdf: check.isPdf });
      }

      setEntries((prev) => [...prev, ...newEntries]);
      if (tasksToRun.length > 0) {
        pendingQueueRef.current.push(...tasksToRun);
        pumpQueue();
      }
    },
    [maxUploadSizeMb, pumpQueue]
  );

  const handleRemoveEntry = useCallback(
    (entry: QueueEntry) => {
      pendingQueueRef.current = pendingQueueRef.current.filter(
        (task) => task.localId !== entry.localId
      );
      const controller = activeControllersRef.current.get(entry.localId);
      if (controller) {
        controller.abort();
        activeControllersRef.current.delete(entry.localId);
      }
      clearEntryTimers(entry.localId);

      setEntries((prev) => prev.filter((item) => item.localId !== entry.localId));

      if (entry.status === 'success' && entry.fileAsset?.id) {
        const assetId = entry.fileAsset.id;
        void fetch(`/api/files/${assetId}`, { method: 'DELETE' })
          .then(() => {
            window.dispatchEvent(new Event('earsip:quota-refresh'));
          })
          .catch(() => {});
      }
    },
    [clearEntryTimers]
  );

  const handleRetryEntry = useCallback(
    (entry: QueueEntry) => {
      const check = preValidateClientFile(entry.file, maxUploadSizeMb);
      if (!check.ok) {
        setEntries((prev) =>
          prev.map((item) =>
            item.localId === entry.localId
              ? {
                  ...item,
                  status: 'error',
                  progress: 0,
                  errorCode: check.code,
                  errorMessage: check.message,
                  retryable: check.retryable,
                }
              : item
          )
        );
        return;
      }

      setEntries((prev) =>
        prev.map((item) =>
          item.localId === entry.localId
            ? {
                ...item,
                status: 'selected',
                progress: 0,
                errorCode: undefined,
                errorMessage: undefined,
                isPdf: check.isPdf,
              }
            : item
        )
      );
      pendingQueueRef.current.push({
        localId: entry.localId,
        file: entry.file,
        isPdf: check.isPdf,
      });
      pumpQueue();
    },
    [maxUploadSizeMb, pumpQueue]
  );

  const handleCancel = useCallback(() => {
    abortAllActive();
    const pendingAssetIds = entries
      .filter((item) => item.status === 'success' && item.fileAsset?.id)
      .map((item) => item.fileAsset!.id);

    setEntries([]);
    setIsDragging(false);
    closeUploadModal();

    if (pendingAssetIds.length > 0) {
      void Promise.allSettled(
        pendingAssetIds.map((id) =>
          fetch(`/api/files/${id}`, { method: 'DELETE' })
        )
      ).then(() => {
        window.dispatchEvent(new Event('earsip:quota-refresh'));
      });
    }
  }, [abortAllActive, closeUploadModal, entries]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleCancel();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, handleCancel]);

  if (!isOpen) {
    return null;
  }

  const successAssets = entries
    .filter((item) => item.status === 'success' && item.fileAsset)
    .map((item) => item.fileAsset!);
  const hasInProgress = entries.some(
    (item) =>
      item.status === 'selected' ||
      item.status === 'compressing' ||
      item.status === 'uploading'
  );
  const canProceed = successAssets.length > 0 && !hasInProgress;
  const batchSummary = summarizeUploadBatch(entries);

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) {
      enqueueFiles(event.target.files);
    }
    event.target.value = '';
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (!isDragging) {
      setIsDragging(true);
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
      return;
    }
    setIsDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    if (event.dataTransfer.files) {
      enqueueFiles(event.dataTransfer.files);
    }
  }

  function handleContinue() {
    if (!canProceed) {
      return;
    }
    setUploadedQueue(successAssets);
    setEntries([]);
    setIsDragging(false);
    closeUploadModal();
    router.push(
      destination === 'surat'
        ? '/arsip-surat?fromUpload=1'
        : '/dokumen-lain?fromUpload=1'
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          handleCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="upload-modal-title"
        className="flex max-h-[88vh] w-full max-w-[600px] flex-col rounded-2xl border border-[#e2e8f0] bg-white shadow-xl"
      >
        <div className="flex items-start justify-between border-b border-[#e2e8f0] px-6 py-4">
          <div>
            <h2
              id="upload-modal-title"
              className="text-base font-bold text-[#0f172a]"
            >
              Upload Dokumen
            </h2>
            <p className="mt-0.5 text-xs text-[#64748b]">
              Unggah satu atau beberapa file PDF/JPG ke penyimpanan Google Drive
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Tutup modal upload"
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <div
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-5 py-7 text-center transition-colors focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:outline-none ${
              isDragging
                ? 'border-[#4f46e5] bg-[#eef2ff]/70'
                : 'border-[#cbd5e1] bg-[#f8fafc] hover:border-[#4f46e5]/60 hover:bg-[#eef2ff]/30'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg"
              onChange={handleFileInputChange}
              tabIndex={-1}
              className="sr-only"
            />
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <UploadCloud className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-semibold text-[#0f172a]">
              Seret &amp; lepas file di sini, atau{' '}
              <span className="text-[#4f46e5] underline decoration-[#4f46e5]/40 underline-offset-2">
                pilih file
              </span>
            </p>
            <p className="mt-1 text-xs text-[#64748b]">
              Format didukung: <span className="font-semibold">PDF</span>,{' '}
              <span className="font-semibold">JPG</span> · Maks.{' '}
              <span className="font-semibold">{maxUploadSizeMb} MB</span> per
              file ({PDF_COMPRESSION_NOTE})
            </p>
          </div>

          {entries.length > 0 && (
            <ul className="space-y-2.5" aria-label="Antrean file upload">
              {entries.map((entry) => {
                const isCompressing = entry.status === 'compressing';
                const isUploading = entry.status === 'uploading';
                const isSelected = entry.status === 'selected';
                const isSuccess = entry.status === 'success';
                const isError = entry.status === 'error';

                const compressedSmaller =
                  isSuccess &&
                  entry.fileAsset &&
                  entry.fileAsset.isCompressed &&
                  entry.fileAsset.storedSizeBytes <
                    entry.fileAsset.originalSizeBytes;

                return (
                  <li
                    key={entry.localId}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      isError
                        ? 'border-rose-200 bg-rose-50/60'
                        : isSuccess
                          ? 'border-emerald-200 bg-emerald-50/40'
                          : 'border-[#e2e8f0] bg-white'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                          isError
                            ? 'bg-rose-100 text-rose-600'
                            : entry.isPdf
                              ? 'bg-[#eef2ff] text-[#4f46e5]'
                              : 'bg-sky-50 text-sky-600'
                        }`}
                      >
                        {entry.isPdf ? (
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <FileImage className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-[#0f172a]">
                            {entry.filename}
                          </p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isSelected && (
                              <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
                                Terpilih
                              </span>
                            )}
                            {isCompressing && (
                              <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                                Dikompres
                              </span>
                            )}
                            {isUploading && (
                              <span className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[11px] font-semibold text-[#4338ca]">
                                Mengunggah
                              </span>
                            )}
                            {isSuccess && (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                                Berhasil
                              </span>
                            )}
                            {isError && (
                              <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                Gagal
                              </span>
                            )}

                            <button
                              type="button"
                              onClick={() => handleRemoveEntry(entry)}
                              aria-label={`Hapus ${entry.filename}`}
                              className="cursor-pointer rounded-md p-1 text-[#64748b] transition-colors hover:bg-slate-200/70 hover:text-[#0f172a]"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="mt-0.5 text-xs text-[#64748b]">
                          {compressedSmaller && entry.fileAsset ? (
                            <>
                              {formatSizeId(entry.fileAsset.originalSizeBytes)}{' '}
                              → {formatSizeId(entry.fileAsset.storedSizeBytes)}{' '}
                              <span className="font-medium text-emerald-700">
                                (Terkompres)
                              </span>
                            </>
                          ) : (
                            formatSizeId(entry.sizeBytes)
                          )}
                        </p>

                        {isSelected && (
                          <p className="mt-1.5 text-xs text-[#64748b]">
                            Siap diunggah
                          </p>
                        )}

                        {(isCompressing || isUploading) && (
                          <div className="mt-2 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-[#4338ca]">
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                              <span>
                                {isCompressing
                                  ? `Mengompres PDF… ${entry.progress}%`
                                  : `Mengunggah ke Google Drive… ${entry.progress}%`}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                              <div
                                className="h-full rounded-full bg-[#4f46e5] transition-all duration-200"
                                style={{ width: `${entry.progress}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {isSuccess && (
                          <div className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                            <CheckCircle2
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>Berhasil diunggah ke Google Drive</span>
                          </div>
                        )}

                        {isError && (
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-medium text-rose-700">
                              <AlertCircle
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{entry.errorMessage}</span>
                            </div>
                            {entry.retryable && (
                              <button
                                type="button"
                                onClick={() => handleRetryEntry(entry)}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50"
                              >
                                <RotateCw
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                <span>Coba ulang</span>
                              </button>
                            )}
                            {entry.errorCode === 'SESSION_EXPIRED' && (
                              <Link
                                href="/login?reason=expired"
                                className="inline-flex items-center rounded-lg border border-rose-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                Masuk kembali
                              </Link>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="space-y-3 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-medium text-[#64748b]">
              {batchSummary || 'Belum ada file dipilih'}
            </p>

            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#64748b]">
                Tujuan:
              </span>
              <div
                role="group"
                aria-label="Pilih tujuan pengarsipan"
                className="inline-flex rounded-lg border border-[#e2e8f0] bg-white p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setDestination('surat')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    destination === 'surat'
                      ? 'bg-[#eef2ff] text-[#4338ca]'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  Arsip Surat
                </button>
                <button
                  type="button"
                  onClick={() => setDestination('dokumen')}
                  className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    destination === 'dokumen'
                      ? 'bg-[#eef2ff] text-[#4338ca]'
                      : 'text-[#64748b] hover:text-[#0f172a]'
                  }`}
                >
                  Dokumen Lain
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={handleCancel}
              className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleContinue}
              disabled={!canProceed}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span>Lanjut isi detail</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
