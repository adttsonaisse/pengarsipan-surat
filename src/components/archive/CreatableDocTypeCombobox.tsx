'use client';

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  Loader2,
} from 'lucide-react';
import type { DocumentTypeItem } from '@/lib/archive/document-types';
import { normalizeLabel } from '@/lib/normalize';
import type { CreatedDocumentType } from './AddDocumentTypeModal';
import {
  getDocumentTypeBadgeStyle,
  shouldShowCreateOption,
  sortDocumentTypesForDisplay,
} from './doc-type-matcher';

export type CreatableDocTypeComboboxProps = {
  id?: string;
  documentTypes: ReadonlyArray<DocumentTypeItem>;
  value: string;
  onChange: (documentTypeId: string) => void;
  onCreated: (created: CreatedDocumentType) => void;
  disabled?: boolean;
  hasError?: boolean;
};

/**
 * Searchable and creatable combobox for selecting or inline-creating `Jenis Dokumen` (`AC-010.1`).
 */
export function CreatableDocTypeCombobox({
  id = 'other-doc-type-combobox',
  documentTypes,
  value,
  onChange,
  onCreated,
  disabled = false,
  hasError = false,
}: CreatableDocTypeComboboxProps) {
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const sortedTypes = useMemo(
    () => sortDocumentTypesForDisplay(documentTypes),
    [documentTypes]
  );

  const selectedItem = useMemo(
    () => sortedTypes.find((item) => item.id === value) ?? null,
    [sortedTypes, value]
  );

  const filteredTypes = useMemo(() => {
    const normalizedQuery = normalizeLabel(query);
    if (!normalizedQuery) {
      return sortedTypes;
    }
    return sortedTypes.filter((item) =>
      normalizeLabel(item.name).includes(normalizedQuery)
    );
  }, [query, sortedTypes]);

  const showCreateOption = useMemo(
    () =>
      shouldShowCreateOption(
        query,
        sortedTypes.map((item) => item.name)
      ),
    [query, sortedTypes]
  );

  const trimmedDisplayQuery = query.trim().replace(/\s+/g, ' ');
  const totalOptions = filteredTypes.length + (showCreateOption ? 1 : 0);
  const boundedActiveIndex =
    totalOptions > 0
      ? Math.min(Math.max(activeIndex, 0), totalOptions - 1)
      : -1;

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    function handleMouseDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        if (!isCreating) {
          setIsOpen(false);
          setQuery('');
          setCreateError(null);
        }
      }
    }

    function handleWindowKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isCreating) {
          setIsOpen(false);
          setQuery('');
          setCreateError(null);
        }
      }
    }

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleWindowKeyDown, { capture: true });

    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleWindowKeyDown, {
        capture: true,
      });
    };
  }, [isCreating, isOpen]);

  function openDropdown() {
    if (disabled || isCreating) {
      return;
    }
    setIsOpen(true);
    setQuery('');
    setCreateError(null);
    const currentIdx = sortedTypes.findIndex((item) => item.id === value);
    setActiveIndex(currentIdx >= 0 ? currentIdx : 0);
  }

  function selectDocumentType(item: DocumentTypeItem) {
    if (isCreating) {
      return;
    }
    onChange(item.id);
    setIsOpen(false);
    setQuery('');
    setCreateError(null);
  }

  async function handleCreateFromQuery() {
    if (!showCreateOption || isCreating || disabled) {
      return;
    }

    const nameToCreate = trimmedDisplayQuery;
    if (!nameToCreate) {
      return;
    }

    setCreateError(null);
    setIsCreating(true);

    try {
      const response = await fetch('/api/document-types', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: nameToCreate }),
      });

      const payload = (await response.json().catch(() => null)) as {
        documentType?: CreatedDocumentType;
        error?: string;
      } | null;

      if (!response.ok || !payload?.documentType) {
        setCreateError(payload?.error ?? 'Gagal menambahkan jenis dokumen');
        setIsCreating(false);
        return;
      }

      onCreated(payload.documentType);
      onChange(payload.documentType.id);
      setIsCreating(false);
      setIsOpen(false);
      setQuery('');
      setCreateError(null);
    } catch {
      setCreateError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsCreating(false);
    }
  }

  function handleInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (disabled || isCreating) {
      return;
    }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (totalOptions > 0) {
        setActiveIndex((boundedActiveIndex + 1) % totalOptions);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!isOpen) {
        openDropdown();
        return;
      }
      if (totalOptions > 0) {
        setActiveIndex((boundedActiveIndex - 1 + totalOptions) % totalOptions);
      }
      return;
    }

    if (event.key === 'Enter') {
      if (!isOpen) {
        return;
      }
      event.preventDefault();
      if (boundedActiveIndex >= 0 && boundedActiveIndex < filteredTypes.length) {
        selectDocumentType(filteredTypes[boundedActiveIndex]);
      } else if (
        showCreateOption &&
        boundedActiveIndex === filteredTypes.length
      ) {
        void handleCreateFromQuery();
      }
      return;
    }

    if (event.key === 'Escape' && isOpen) {
      event.preventDefault();
      event.stopPropagation();
      setIsOpen(false);
      setQuery('');
      setCreateError(null);
      return;
    }

    if (event.key === 'Tab' && isOpen) {
      setIsOpen(false);
      setQuery('');
      setCreateError(null);
    }
  }

  const selectedBadgeStyle = selectedItem
    ? getDocumentTypeBadgeStyle(selectedItem.badgeColor)
    : null;

  const activeDescendantId =
    isOpen && boundedActiveIndex >= 0
      ? `${listboxId}-option-${boundedActiveIndex}`
      : undefined;

  return (
    <div ref={containerRef} className="relative min-w-0 flex-1">
      <div className="relative flex items-center">
        {selectedBadgeStyle && (!isOpen || query.length === 0) && (
          <span
            className={`pointer-events-none absolute left-3.5 h-2 w-2 rounded-full ${selectedBadgeStyle.dotClass}`}
            aria-hidden="true"
          />
        )}

        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={activeDescendantId}
          aria-invalid={hasError || Boolean(createError)}
          autoComplete="off"
          disabled={disabled || isCreating}
          value={isOpen ? query : (selectedItem?.name ?? '')}
          placeholder={
            isOpen
              ? selectedItem
                ? `Terpilih: ${selectedItem.name} — ketik untuk cari/tambah`
                : 'Ketik untuk mencari atau tambah jenis baru...'
              : 'Pilih atau ketik jenis dokumen...'
          }
          onFocus={() => {
            if (!isOpen) {
              openDropdown();
            }
          }}
          onClick={() => {
            if (!isOpen) {
              openDropdown();
            }
          }}
          onChange={(event) => {
            if (!isOpen) {
              setIsOpen(true);
            }
            setQuery(event.target.value);
            setActiveIndex(0);
            if (createError) {
              setCreateError(null);
            }
          }}
          onKeyDown={handleInputKeyDown}
          className={`w-full rounded-xl border bg-white py-2.5 pr-9 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
            selectedBadgeStyle && (!isOpen || query.length === 0)
              ? 'pl-7.5'
              : 'pl-3.5'
          } ${
            hasError || createError
              ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
              : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
          }`}
        />

        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || isCreating}
          aria-label={
            isOpen ? 'Tutup daftar jenis dokumen' : 'Buka daftar jenis dokumen'
          }
          onClick={() => {
            if (isOpen) {
              setIsOpen(false);
              setQuery('');
              setCreateError(null);
            } else {
              openDropdown();
              inputRef.current?.focus();
            }
          }}
          className="absolute right-2.5 cursor-pointer rounded-md p-1 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isCreating ? (
            <Loader2
              className="h-4 w-4 animate-spin text-[#4f46e5]"
              aria-hidden="true"
            />
          ) : (
            <ChevronDown
              className={`h-4 w-4 transition-transform ${
                isOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          )}
        </button>
      </div>

      {isOpen && (
        <div className="absolute z-30 mt-1.5 w-full overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-lg">
          <ul
            id={listboxId}
            role="listbox"
            aria-label="Pilihan jenis dokumen"
            className="max-h-60 overflow-y-auto p-1.5"
          >
            {filteredTypes.map((item, idx) => {
              const isSelected = item.id === value;
              const isActive = idx === boundedActiveIndex;
              const badgeStyle = getDocumentTypeBadgeStyle(item.badgeColor);

              return (
                <li
                  key={item.id}
                  id={`${listboxId}-option-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    selectDocumentType(item);
                  }}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-xs transition-colors ${
                    isActive
                      ? 'bg-[#eef2ff] text-[#312e81]'
                      : 'text-[#0f172a] hover:bg-[#f8fafc]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${badgeStyle.dotClass}`}
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold">{item.name}</span>
                    <span className="shrink-0 text-[11px] font-medium text-[#64748b]">
                      · {item.count.toLocaleString('id-ID')} dok.
                    </span>
                  </div>

                  {isSelected && (
                    <Check
                      className="h-3.5 w-3.5 shrink-0 text-[#4f46e5]"
                      aria-hidden="true"
                    />
                  )}
                </li>
              );
            })}

            {filteredTypes.length === 0 && !showCreateOption && (
              <li className="px-3 py-2.5 text-center text-xs text-[#64748b]">
                Tidak ada jenis dokumen yang cocok.
              </li>
            )}

            {showCreateOption && (
              <li
                id={`${listboxId}-option-${filteredTypes.length}`}
                role="option"
                aria-selected={false}
                onMouseDown={(event) => {
                  event.preventDefault();
                  void handleCreateFromQuery();
                }}
                onMouseEnter={() => setActiveIndex(filteredTypes.length)}
                className={`mt-1 flex cursor-pointer items-center gap-2 rounded-lg border-t border-[#f1f5f9] px-3 py-2.5 text-xs font-semibold transition-colors ${
                  boundedActiveIndex === filteredTypes.length
                    ? 'bg-[#eef2ff] text-[#4338ca]'
                    : 'text-[#4f46e5] hover:bg-[#eef2ff]/60'
                }`}
              >
                {isCreating && (
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate">
                  {isCreating
                    ? `Menambahkan “${trimmedDisplayQuery}”...`
                    : `+ Tambah jenis “${trimmedDisplayQuery}”`}
                </span>
              </li>
            )}
          </ul>

          {createError && (
            <div
              role="alert"
              className="flex items-center gap-1.5 border-t border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              <AlertCircle
                className="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
              <span>{createError}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
