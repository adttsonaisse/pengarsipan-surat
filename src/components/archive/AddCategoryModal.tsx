'use client';

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { AlertCircle, Loader2, Tag, X } from 'lucide-react';

export type CreatedLetterCategory = {
  id: string;
  name: string;
};

export type ExistingCategoryChip = {
  id: string;
  name: string;
  count?: number;
};

export type AddCategoryModalProps = {
  open: boolean;
  onClose: () => void;
  onCreated?: (category: CreatedLetterCategory) => void;
  existingCategories?: ReadonlyArray<ExistingCategoryChip>;
};

function AddCategoryDialog({
  onClose,
  onCreated,
  existingCategories,
}: Omit<AddCategoryModalProps, 'open'>) {
  const [name, setName] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [loadedCategories, setLoadedCategories] = useState<
    ExistingCategoryChip[]
  >([]);
  const [isLoadingList, setIsLoadingList] = useState(
    existingCategories === undefined
  );

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isSubmitting) {
          onClose();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isSubmitting, onClose]);

  useEffect(() => {
    if (existingCategories !== undefined) {
      return;
    }

    const controller = new AbortController();
    fetch('/api/letter-categories', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) {
          return;
        }
        const data = (await res.json().catch(() => null)) as {
          categories?: ExistingCategoryChip[];
        } | null;
        if (data?.categories) {
          setLoadedCategories(data.categories);
        }
      })
      .catch(() => {
        // Ignore abort or transient fetch failures when loading reference chips.
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingList(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [existingCategories]);

  const chips = existingCategories ?? loadedCategories;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleanedName = name.trim().replace(/\s+/g, ' ');
    if (!cleanedName) {
      setErrorMessage('Nama kategori wajib diisi');
      inputRef.current?.focus();
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch('/api/letter-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: cleanedName }),
      });

      const payload = (await response.json().catch(() => null)) as {
        category?: CreatedLetterCategory;
        error?: string;
      } | null;

      if (!response.ok || !payload?.category) {
        setErrorMessage(payload?.error ?? 'Gagal menyimpan kategori surat');
        setIsSubmitting(false);
        inputRef.current?.focus();
        return;
      }

      onCreated?.(payload.category);
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-category-modal-title"
        className="w-full max-w-[440px] rounded-2xl border border-[#e2e8f0] bg-white shadow-xl"
      >
        <div className="flex items-start justify-between border-b border-[#e2e8f0] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Tag className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="add-category-modal-title"
                className="text-base font-bold text-[#0f172a]"
              >
                Tambah Kategori
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Tambahkan kategori surat baru ke master data
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              if (!isSubmitting) {
                onClose();
              }
            }}
            disabled={isSubmitting}
            aria-label="Tutup modal tambah kategori"
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="space-y-4 px-6 py-5">
            <div>
              <label
                htmlFor="category-name-input"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                Nama Kategori <span className="text-rose-600">*</span>
              </label>
              <input
                ref={inputRef}
                id="category-name-input"
                name="name"
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
                placeholder="Contoh: Memo Pimpinan"
                disabled={isSubmitting}
                aria-invalid={Boolean(errorMessage)}
                aria-describedby={
                  errorMessage ? 'category-name-error' : undefined
                }
                className={`w-full rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                  errorMessage
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                    : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                }`}
              />
              {errorMessage && (
                <p
                  id="category-name-error"
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{errorMessage}</span>
                </p>
              )}
            </div>

            <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3.5">
              <p className="mb-2 text-[11px] font-semibold tracking-wide text-[#64748b] uppercase">
                Kategori yang sudah ada
              </p>
              {isLoadingList ? (
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 5 }).map((_, idx) => (
                    <span
                      key={idx}
                      className="h-6 w-16 animate-pulse rounded-full bg-[#e2e8f0]"
                    />
                  ))}
                </div>
              ) : chips.length === 0 ? (
                <p className="text-xs text-[#64748b]">Belum ada kategori.</p>
              ) : (
                <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
                  {chips.map((cat) => (
                    <span
                      key={cat.id}
                      className="inline-flex items-center rounded-full border border-[#e2e8f0] bg-white px-2.5 py-1 text-xs font-medium text-[#475569]"
                    >
                      {cat.name}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] focus-visible:ring-2 focus-visible:ring-[#4f46e5] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isSubmitting && (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              )}
              <span>{isSubmitting ? 'Menyimpan...' : 'Simpan Kategori'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Reusable 440px inline modal for adding a new letter category without losing parent form state.
 */
export function AddCategoryModal({
  open,
  onClose,
  onCreated,
  existingCategories,
}: AddCategoryModalProps) {
  if (!open) {
    return null;
  }

  return (
    <AddCategoryDialog
      onClose={onClose}
      onCreated={onCreated}
      existingCategories={existingCategories}
    />
  );
}
