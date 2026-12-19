'use client';

import { useUploadModal } from '@/components/upload/UploadModalContext';
import {
  pdfCompressionNote,
  uploadFile,
} from '@/components/upload/upload-file';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileImage,
  FileText,
  Hash,
  Info,
  Loader2,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type { LetterType } from '@/db/schema';
import type { LetterCategoryItem } from '@/lib/archive/categories';
import type {
  LetterDetail,
  LetterFileAssetSummary,
} from '@/lib/archive/letters';
import type { UploadedFileAsset } from '@/components/upload/batch-summary';
import {
  AddCategoryModal,
  type CreatedLetterCategory,
} from './AddCategoryModal';
import {
  formatFileRatio,
  formatRecordedAtId,
  getFileFormatLabel,
  getTodayJakartaIso,
} from './letter-formatters';

export type LetterFormDrawerProps = {
  open: boolean;
  onClose: () => void;
  categories: ReadonlyArray<LetterCategoryItem>;
  onCategoryCreated?: (category: CreatedLetterCategory) => void;
  initialLetter?: LetterDetail | null;
  defaultLetterType?: LetterType;
  queuedFile?: UploadedFileAsset | null;
  queueProgress?: { current: number; total: number } | null;
  onSaved?: (result: {
    letter: LetterDetail;
    mode: 'create' | 'edit';
    duplicateWarning?: string;
  }) => void;
};

type FieldErrors = {
  letterNumber?: string;
  title?: string;
  categoryId?: string;
  senderOrRecipient?: string;
  letterDate?: string;
  fileAsset?: string;
};

function preValidateFile(
  file: File,
  maxUploadSizeMb: number
): { ok: true; isPdf: boolean } | { ok: false; message: string } {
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
      message: 'Format file tidak didukung, hanya PDF atau JPG',
    };
  }

  if (file.size > maxUploadSizeMb * 1024 * 1024) {
    return {
      ok: false,
      message: `Ukuran terlalu besar, maks. ${maxUploadSizeMb} MB`,
    };
  }

  return { ok: true, isPdf };
}

function LetterFormDrawerBody({
  onClose,
  categories,
  onCategoryCreated,
  initialLetter,
  defaultLetterType = 'MASUK',
  queuedFile,
  queueProgress,
  onSaved,
}: Omit<LetterFormDrawerProps, 'open'>) {
  const isEditMode = Boolean(initialLetter);

  const [letterType, setLetterType] = useState<LetterType>(
    initialLetter?.letterType ?? defaultLetterType
  );
  const [letterNumber, setLetterNumber] = useState(
    initialLetter?.letterNumber ?? ''
  );
  const [title, setTitle] = useState(initialLetter?.title ?? '');
  const [categoryId, setCategoryId] = useState(initialLetter?.categoryId ?? '');
  const [senderOrRecipient, setSenderOrRecipient] = useState(
    initialLetter?.senderOrRecipient ?? ''
  );
  const [letterDate, setLetterDate] = useState(
    initialLetter?.letterDate ?? getTodayJakartaIso()
  );
  const [notes, setNotes] = useState(initialLetter?.notes ?? '');
  const [recordedPreview] = useState(() =>
    initialLetter
      ? formatRecordedAtId(initialLetter.recordedAt)
      : formatRecordedAtId(new Date())
  );

  const [fileAsset, setFileAsset] = useState<LetterFileAssetSummary | null>(
    () => {
      if (initialLetter) {
        return initialLetter.fileAsset;
      }
      if (queuedFile) {
        return {
          id: queuedFile.id,
          originalFilename: queuedFile.originalFilename,
          mimeType: queuedFile.mimeType,
          originalSizeBytes: queuedFile.originalSizeBytes,
          storedSizeBytes: queuedFile.storedSizeBytes,
          isCompressed: queuedFile.isCompressed,
        };
      }
      return null;
    }
  );

  const [isUploading, setIsUploading] = useState(false);
  const { uploadTransport, pdfCompressionEnabled, userId, maxUploadSizeMb } =
    useUploadModal();
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingFilename, setUploadingFilename] = useState<string | null>(
    null
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [addedCategories, setAddedCategories] = useState<LetterCategoryItem[]>(
    []
  );
  const [aiNoticeVisible, setAiNoticeVisible] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const formScrollRef = useRef<HTMLDivElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);
  const uploadTimerRef = useRef<number | null>(null);
  const aiTimerRef = useRef<number | null>(null);
  const sessionPendingIdsRef = useRef<Set<string>>(new Set());

  const mergedCategories = useMemo(() => {
    const byId = new Map<string, LetterCategoryItem>();
    for (const cat of categories) {
      byId.set(cat.id, cat);
    }
    for (const extra of addedCategories) {
      if (!byId.has(extra.id)) {
        byId.set(extra.id, extra);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'id')
    );
  }, [categories, addedCategories]);

  useEffect(() => {
    return () => {
      if (uploadTimerRef.current !== null) {
        window.clearInterval(uploadTimerRef.current);
      }
      if (aiTimerRef.current !== null) {
        window.clearTimeout(aiTimerRef.current);
      }
      uploadAbortRef.current?.abort();
    };
  }, []);

  function clearUploadTimer() {
    if (uploadTimerRef.current !== null) {
      window.clearInterval(uploadTimerRef.current);
      uploadTimerRef.current = null;
    }
  }

  function handleRequestClose() {
    if (isSubmitting) {
      return;
    }

    uploadAbortRef.current?.abort();
    clearUploadTimer();

    const pendingIds = Array.from(sessionPendingIdsRef.current);
    sessionPendingIdsRef.current.clear();
    if (pendingIds.length > 0) {
      void Promise.allSettled(
        pendingIds.map((id) => fetch(`/api/files/${id}`, { method: 'DELETE' }))
      ).then(() => {
        window.dispatchEvent(new Event('earsip:quota-refresh'));
      });
    }

    onClose();
  }

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isAddCategoryOpen && !isSubmitting) {
        event.preventDefault();
        handleRequestClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  });

  async function uploadSingleFile(file: File) {
    if (isUploading || isSubmitting) {
      return;
    }

    const validation = preValidateFile(file, maxUploadSizeMb);
    if (!validation.ok) {
      setUploadError(validation.message);
      return;
    }

    setUploadError(null);
    setFieldErrors((prev) => ({ ...prev, fileAsset: undefined }));
    setIsUploading(true);
    setUploadingFilename(file.name);
    setUploadProgress(validation.isPdf ? 14 : 26);

    const controller = new AbortController();
    uploadAbortRef.current = controller;

    const maxSimulated = validation.isPdf ? 90 : 88;
    clearUploadTimer();
    uploadTimerRef.current = window.setInterval(() => {
      setUploadProgress((prev) => {
        if (prev >= maxSimulated) {
          return prev;
        }
        const step = Math.max(1, Math.round((maxSimulated + 2 - prev) * 0.16));
        return Math.min(maxSimulated, prev + step);
      });
    }, 220);

    try {
      const response = await uploadFile(file, {
        transport: uploadTransport,
        userId,
        maxUploadSizeMb,
        signal: controller.signal,
        onTransferProgress: (percentage) => {
          const mapped = 4 + Math.round(percentage * 0.66);
          setUploadProgress((prev) => Math.max(prev, mapped));
        },
        onServerPhase: () => {
          setUploadProgress((prev) => Math.max(prev, 72));
        },
      });

      const payload = (await response.json().catch(() => null)) as {
        fileAsset?: UploadedFileAsset;
        error?: string;
      } | null;

      clearUploadTimer();

      if (!response.ok || !payload?.fileAsset) {
        setUploadError(
          payload?.error ?? 'Gagal mengunggah file ke penyimpanan'
        );
        setIsUploading(false);
        setUploadProgress(0);
        setUploadingFilename(null);
        return;
      }

      const uploaded = payload.fileAsset;
      sessionPendingIdsRef.current.add(uploaded.id);
      setFileAsset({
        id: uploaded.id,
        originalFilename: uploaded.originalFilename,
        mimeType: uploaded.mimeType,
        originalSizeBytes: uploaded.originalSizeBytes,
        storedSizeBytes: uploaded.storedSizeBytes,
        isCompressed: uploaded.isCompressed,
      });
      setUploadProgress(100);
      setIsUploading(false);
      setUploadingFilename(null);
      window.dispatchEvent(new Event('earsip:quota-refresh'));
    } catch (error) {
      clearUploadTimer();
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setUploadError('Gagal terhubung ke server saat mengunggah file');
      setIsUploading(false);
      setUploadProgress(0);
      setUploadingFilename(null);
    } finally {
      uploadAbortRef.current = null;
    }
  }

  function handleRemoveFile() {
    if (!fileAsset || isSubmitting) {
      return;
    }

    const removedId = fileAsset.id;
    const isInitialAttachedAsset =
      initialLetter !== undefined &&
      initialLetter !== null &&
      initialLetter.fileAsset.id === removedId;
    const isQueuedPendingAsset =
      queuedFile !== undefined &&
      queuedFile !== null &&
      queuedFile.id === removedId;
    const isSessionPending = sessionPendingIdsRef.current.has(removedId);

    setFileAsset(null);
    setUploadError(null);
    setUploadProgress(0);

    if (!isInitialAttachedAsset && (isSessionPending || isQueuedPendingAsset)) {
      sessionPendingIdsRef.current.delete(removedId);
      void fetch(`/api/files/${removedId}`, { method: 'DELETE' })
        .then(() => {
          window.dispatchEvent(new Event('earsip:quota-refresh'));
        })
        .catch(() => {});
    }
  }

  function handleFileInputChange(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (selected) {
      void uploadSingleFile(selected);
    }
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
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) {
      void uploadSingleFile(dropped);
    }
  }

  function handleTriggerAiScan() {
    setAiNoticeVisible(true);
    if (aiTimerRef.current !== null) {
      window.clearTimeout(aiTimerRef.current);
    }
    aiTimerRef.current = window.setTimeout(() => {
      setAiNoticeVisible(false);
    }, 3500);
  }

  function validateForm(): FieldErrors {
    const errors: FieldErrors = {};
    if (!letterNumber.trim()) {
      errors.letterNumber = 'Nomor surat wajib diisi';
    }
    if (!title.trim()) {
      errors.title = 'Judul / perihal wajib diisi';
    }
    if (!categoryId) {
      errors.categoryId = 'Kategori surat wajib dipilih';
    }
    if (!senderOrRecipient.trim()) {
      errors.senderOrRecipient =
        letterType === 'KELUAR'
          ? 'Tujuan / penerima wajib diisi'
          : 'Pengirim wajib diisi';
    }
    if (!letterDate) {
      errors.letterDate = 'Tanggal surat wajib diisi';
    }
    if (!fileAsset) {
      errors.fileAsset = 'File surat wajib diunggah';
    }
    return errors;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || isUploading) {
      return;
    }

    const errors = validateForm();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError('Lengkapi seluruh field wajib terlebih dahulu.');
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!fileAsset) {
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setIsSubmitting(true);

    const trimmedNotes = notes.trim();
    const basePayload = {
      letterType,
      letterNumber: letterNumber.trim(),
      title: title.trim(),
      categoryId,
      senderOrRecipient: senderOrRecipient.trim(),
      letterDate,
      notes: trimmedNotes.length > 0 ? trimmedNotes : null,
      fileAssetId: fileAsset.id,
    };

    try {
      const endpoint = isEditMode
        ? `/api/letters/${initialLetter!.id}`
        : '/api/letters';
      const method = isEditMode ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(basePayload),
      });

      const payload = (await response.json().catch(() => null)) as {
        letter?: LetterDetail;
        duplicateWarning?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.letter) {
        setSubmitError(payload?.error ?? 'Gagal menyimpan arsip surat');
        setIsSubmitting(false);
        formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      sessionPendingIdsRef.current.delete(fileAsset.id);
      setIsSubmitting(false);

      onSaved?.({
        letter: payload.letter,
        mode: isEditMode ? 'edit' : 'create',
        duplicateWarning: payload.duplicateWarning,
      });
    } catch {
      setSubmitError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSubmitting(false);
      formScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  const ratio = fileAsset ? formatFileRatio(fileAsset) : null;
  const formatBadge = fileAsset
    ? getFileFormatLabel(fileAsset.mimeType, fileAsset.originalFilename)
    : null;

  return (
    <>
      <div
        className="fixed inset-0 z-40 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            handleRequestClose();
          }
        }}
      >
        <aside
          role="dialog"
          aria-modal="true"
          aria-labelledby="letter-form-drawer-title"
          className="flex h-full w-full max-w-[540px] flex-col border-l border-[#e2e8f0] bg-white shadow-2xl"
        >
          <div className="shrink-0 border-b border-[#e2e8f0] px-6 py-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="letter-form-drawer-title"
                  className="text-base font-bold text-[#0f172a]"
                >
                  {isEditMode ? 'Edit Arsip Surat' : 'Tambah Arsip Surat'}
                </h2>
                <p className="mt-0.5 text-xs text-[#64748b]">
                  {isEditMode
                    ? 'Perbarui metadata atau lampiran arsip surat'
                    : 'Catat metadata surat resmi beserta file lampiran PDF/JPG'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestClose}
                disabled={isSubmitting}
                aria-label="Tutup drawer form surat"
                className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {queueProgress && queueProgress.total > 0 && (
              <div className="mt-3 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-[#4338ca]">
                    File {queueProgress.current} dari {queueProgress.total}
                  </span>
                  <span className="truncate font-medium text-[#475569]">
                    {queuedFile?.originalFilename ?? fileAsset?.originalFilename ?? ''}
                  </span>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/80">
                  <div
                    className="h-full rounded-full bg-[#4f46e5] transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (queueProgress.current / queueProgress.total) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            noValidate
            className="flex min-h-0 flex-1 flex-col"
          >
            <div
              ref={formScrollRef}
              className="flex-1 space-y-4 overflow-y-auto px-6 py-5"
            >
              {submitError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-medium text-rose-700"
                >
                  <AlertCircle
                    className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                  <span>{submitError}</span>
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0f172a]">
                    Jenis Surat <span className="text-rose-600">*</span>
                  </span>
                  <span className="text-[11px] font-medium text-[#64748b]">
                    Hanya Masuk / Keluar
                  </span>
                </div>
                <div
                  role="group"
                  aria-label="Pilih jenis surat"
                  className="grid grid-cols-2 gap-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1"
                >
                  {(
                    [
                      { value: 'MASUK', label: 'Surat Masuk' },
                      { value: 'KELUAR', label: 'Surat Keluar' },
                    ] as const
                  ).map((option) => {
                    const active = letterType === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setLetterType(option.value);
                          setFieldErrors((prev) => ({
                            ...prev,
                            senderOrRecipient: undefined,
                          }));
                        }}
                        disabled={isSubmitting}
                        className={`cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold transition-all ${
                          active
                            ? 'bg-white text-[#4338ca] shadow-xs ring-1 ring-[#e2e8f0]'
                            : 'text-[#64748b] hover:text-[#0f172a]'
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="letter-number-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Nomor Surat <span className="text-rose-600">*</span>
                </label>
                <div className="relative">
                  <Hash
                    className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
                    aria-hidden="true"
                  />
                  <input
                    id="letter-number-input"
                    name="letterNumber"
                    type="text"
                    required
                    maxLength={200}
                    value={letterNumber}
                    onChange={(event) => {
                      setLetterNumber(event.target.value);
                      if (fieldErrors.letterNumber) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          letterNumber: undefined,
                        }));
                      }
                    }}
                    placeholder="Contoh: 112/SM/XII/2026"
                    disabled={isSubmitting}
                    aria-invalid={Boolean(fieldErrors.letterNumber)}
                    className={`w-full rounded-xl border bg-white py-2.5 pr-3.5 pl-9 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                      fieldErrors.letterNumber
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                        : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                    }`}
                  />
                </div>
                {fieldErrors.letterNumber && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.letterNumber}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="letter-title-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Judul / Perihal <span className="text-rose-600">*</span>
                </label>
                <input
                  id="letter-title-input"
                  name="title"
                  type="text"
                  required
                  maxLength={300}
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    if (fieldErrors.title) {
                      setFieldErrors((prev) => ({ ...prev, title: undefined }));
                    }
                  }}
                  placeholder="Contoh: Undangan Rapat Koordinasi Evaluasi Tahunan"
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.title)}
                  className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                    fieldErrors.title
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                      : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                  }`}
                />
                {fieldErrors.title && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.title}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="letter-category-select"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Kategori <span className="text-rose-600">*</span>
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="letter-category-select"
                    name="categoryId"
                    required
                    value={categoryId}
                    onChange={(event) => {
                      setCategoryId(event.target.value);
                      if (fieldErrors.categoryId) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          categoryId: undefined,
                        }));
                      }
                    }}
                    disabled={isSubmitting}
                    aria-invalid={Boolean(fieldErrors.categoryId)}
                    className={`min-w-0 flex-1 rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0f172a] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                      fieldErrors.categoryId
                        ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                        : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                    }`}
                  >
                    <option value="">Pilih kategori...</option>
                    {mergedCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => setIsAddCategoryOpen(true)}
                    disabled={isSubmitting}
                    className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2.5 text-xs font-semibold text-[#4338ca] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Kategori</span>
                  </button>
                </div>
                {fieldErrors.categoryId && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.categoryId}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="letter-sender-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  {letterType === 'KELUAR' ? 'Tujuan / Penerima' : 'Pengirim'}{' '}
                  <span className="text-rose-600">*</span>
                </label>
                <input
                  id="letter-sender-input"
                  name="senderOrRecipient"
                  type="text"
                  required
                  maxLength={255}
                  value={senderOrRecipient}
                  onChange={(event) => {
                    setSenderOrRecipient(event.target.value);
                    if (fieldErrors.senderOrRecipient) {
                      setFieldErrors((prev) => ({
                        ...prev,
                        senderOrRecipient: undefined,
                      }));
                    }
                  }}
                  placeholder={
                    letterType === 'KELUAR'
                      ? 'Contoh: Kepala Dinas Pendidikan'
                      : 'Contoh: Sekretariat Daerah'
                  }
                  disabled={isSubmitting}
                  aria-invalid={Boolean(fieldErrors.senderOrRecipient)}
                  className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                    fieldErrors.senderOrRecipient
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                      : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                  }`}
                />
                {fieldErrors.senderOrRecipient && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.senderOrRecipient}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="letter-date-input"
                    className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                  >
                    Tanggal Surat <span className="text-rose-600">*</span>
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="letter-date-input"
                      name="letterDate"
                      type="date"
                      required
                      value={letterDate}
                      onChange={(event) => {
                        setLetterDate(event.target.value);
                        if (fieldErrors.letterDate) {
                          setFieldErrors((prev) => ({
                            ...prev,
                            letterDate: undefined,
                          }));
                        }
                      }}
                      disabled={isSubmitting}
                      aria-invalid={Boolean(fieldErrors.letterDate)}
                      className={`min-w-0 flex-1 rounded-xl border bg-white px-3 py-2.5 text-sm text-[#0f172a] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                        fieldErrors.letterDate
                          ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                          : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={handleTriggerAiScan}
                      disabled={isSubmitting}
                      title="Pindai tanggal surat secara otomatis"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-2.5 text-xs font-semibold text-[#475569] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] hover:text-[#4338ca] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>AI scan</span>
                    </button>
                  </div>
                  {fieldErrors.letterDate && (
                    <p className="mt-1 text-xs font-medium text-rose-600">
                      {fieldErrors.letterDate}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="letter-recorded-at-input"
                    className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                  >
                    Tanggal Rekam
                  </label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#64748b]"
                      aria-hidden="true"
                    />
                    <input
                      id="letter-recorded-at-input"
                      type="text"
                      readOnly
                      aria-readonly="true"
                      tabIndex={-1}
                      value={recordedPreview}
                      className="w-full cursor-not-allowed rounded-xl border border-[#e2e8f0] bg-[#f1f5f9] py-2.5 pr-3 pl-8.5 text-xs font-medium text-[#475569] focus:outline-none"
                    />
                  </div>
                  <p className="mt-1 text-[11px] text-[#64748b]">
                    {isEditMode
                      ? 'Terkunci dari waktu rekam server'
                      : 'Diisi otomatis oleh sistem saat simpan'}
                  </p>
                </div>
              </div>

              {aiNoticeVisible && (
                <div
                  role="status"
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2.5 text-xs font-medium text-[#4338ca]"
                >
                  <div className="flex items-center gap-2">
                    <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Fitur AI scan segera aktif</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAiNoticeVisible(false)}
                    aria-label="Tutup pemberitahuan AI scan"
                    className="cursor-pointer rounded p-0.5 text-[#4338ca] hover:bg-white/60"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#0f172a]">
                  File Surat <span className="text-rose-600">*</span>
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,application/pdf,image/jpeg"
                  onChange={handleFileInputChange}
                  className="sr-only"
                />

                {!fileAsset && !isUploading && (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragEnter={handleDragOver}
                    onDragOver={handleDragOver}
                    onDragLeave={handleDragLeave}
                    onDrop={handleDrop}
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:outline-none ${
                      isDragging
                        ? 'border-[#4f46e5] bg-[#eef2ff]/60'
                        : fieldErrors.fileAsset
                          ? 'border-rose-300 bg-rose-50/40 hover:border-rose-400'
                          : 'border-[#cbd5e1] bg-[#f8fafc] hover:border-[#4f46e5]/60 hover:bg-[#eef2ff]/30'
                    }`}
                  >
                    <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
                      <UploadCloud className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <p className="text-xs font-semibold text-[#0f172a]">
                      Seret &amp; lepas file atau{' '}
                      <span className="text-[#4f46e5] underline decoration-[#4f46e5]/40 underline-offset-2">
                        pilih file
                      </span>
                    </p>
                    <p className="mt-1 text-[11px] text-[#64748b]">
                      PDF atau JPG · {pdfCompressionNote(pdfCompressionEnabled)}
                    </p>
                  </div>
                )}

                {isUploading && (
                  <div className="rounded-xl border border-[#c7d2fe] bg-[#eef2ff]/50 p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#4338ca]">
                      <div className="flex min-w-0 items-center gap-2">
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin"
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {uploadingFilename ?? 'Mengunggah file...'}
                        </span>
                      </div>
                      <span>{uploadProgress}%</span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
                      <div
                        className="h-full rounded-full bg-[#4f46e5] transition-all duration-200"
                        style={{ width: `${uploadProgress}%` }}
                      />
                    </div>
                  </div>
                )}

                {fileAsset && !isUploading && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-3.5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-[#4f46e5] shadow-2xs ring-1 ring-[#e2e8f0]">
                        {formatBadge === 'PDF' ? (
                          <FileText className="h-4 w-4" aria-hidden="true" />
                        ) : (
                          <FileImage className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-xs font-semibold text-[#0f172a]">
                            {fileAsset.originalFilename}
                          </p>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <CheckCircle2
                              className="h-4 w-4 text-emerald-600"
                              aria-label="File siap dilampirkan"
                            />
                            <button
                              type="button"
                              onClick={handleRemoveFile}
                              disabled={isSubmitting}
                              aria-label="Hapus file surat"
                              className="cursor-pointer rounded-md p-1 text-[#64748b] transition-colors hover:bg-rose-100 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <Trash2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        </div>

                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#64748b]">
                          <span className="font-semibold text-[#475569]">
                            {formatBadge}
                          </span>
                          <span>·</span>
                          <span>{ratio?.text}</span>
                          {ratio?.compressed && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                              Terkompres
                            </span>
                          )}
                        </div>

                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-emerald-100">
                          <div className="h-full w-full rounded-full bg-emerald-500" />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {uploadError && (
                  <p
                    role="alert"
                    className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                  >
                    <AlertCircle
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{uploadError}</span>
                  </p>
                )}

                {fieldErrors.fileAsset && !uploadError && (
                  <p className="mt-1 text-xs font-medium text-rose-600">
                    {fieldErrors.fileAsset}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="letter-notes-textarea"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Keterangan{' '}
                  <span className="font-normal text-[#64748b]">(opsional)</span>
                </label>
                <textarea
                  id="letter-notes-textarea"
                  name="notes"
                  rows={3}
                  maxLength={2000}
                  value={notes}
                  onChange={(event) => setNotes(event.target.value)}
                  placeholder="Catatan tambahan atau ringkasan isi surat..."
                  disabled={isSubmitting}
                  className="w-full rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:border-[#4f46e5] focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc]"
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2.5 border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
              <button
                type="button"
                onClick={handleRequestClose}
                disabled={isSubmitting}
                className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSubmitting || isUploading}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isSubmitting
                    ? 'Menyimpan...'
                    : isEditMode
                      ? 'Simpan Perubahan'
                      : 'Simpan Arsip'}
                </span>
              </button>
            </div>
          </form>
        </aside>
      </div>

      <AddCategoryModal
        open={isAddCategoryOpen}
        onClose={() => setIsAddCategoryOpen(false)}
        existingCategories={mergedCategories}
        onCreated={(created) => {
          setAddedCategories((prev) => [
            ...prev,
            { id: created.id, name: created.name, count: 0 },
          ]);
          setCategoryId(created.id);
          setFieldErrors((prev) => ({ ...prev, categoryId: undefined }));
          onCategoryCreated?.(created);
        }}
      />
    </>
  );
}

/**
 * 540px slide-over drawer supporting Create, Edit, and Upload-Queue archiving for Surat Masuk/Keluar.
 */
export function LetterFormDrawer({
  open,
  onClose,
  categories,
  onCategoryCreated,
  initialLetter,
  defaultLetterType,
  queuedFile,
  queueProgress,
  onSaved,
}: LetterFormDrawerProps) {
  if (!open) {
    return null;
  }

  const formKey = initialLetter
    ? `edit-${initialLetter.id}-${initialLetter.updatedAt}`
    : queuedFile
      ? `queue-${queuedFile.id}`
      : 'create-new';

  return (
    <LetterFormDrawerBody
      key={formKey}
      onClose={onClose}
      categories={categories}
      onCategoryCreated={onCategoryCreated}
      initialLetter={initialLetter}
      defaultLetterType={defaultLetterType}
      queuedFile={queuedFile}
      queueProgress={queueProgress}
      onSaved={onSaved}
    />
  );
}
