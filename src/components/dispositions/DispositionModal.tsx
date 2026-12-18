'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Calendar,
  Check,
  ChevronDown,
  Loader2,
  RotateCw,
  Send,
  Users,
  X,
} from 'lucide-react';
import { getTodayJakartaIso } from '@/components/archive/letter-formatters';

export type DepartmentOption = {
  id: string;
  name: string;
  picName: string;
};

export type DispositionModalLetterContext = {
  id: string;
  letterNumber: string;
  title: string;
};

export type DispositionModalProps = {
  open: boolean;
  letter: DispositionModalLetterContext | null;
  onClose: () => void;
  onSent?: () => void;
};

const QUICK_INSTRUCTION_CHIPS = [
  'Tindak lanjuti',
  'Pelajari',
  'Hadiri',
  'Koordinasikan',
  'Arsipkan',
] as const;

const MAX_INSTRUCTION_LENGTH = 200;

function appendInstructionChip(current: string, chip: string): string {
  const trimmed = current.trim();
  if (!trimmed) {
    return chip.slice(0, MAX_INSTRUCTION_LENGTH);
  }

  const existingTokens = trimmed
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (existingTokens.includes(chip.toLowerCase())) {
    return current;
  }

  const separator = /[,;.]\s*$/.test(trimmed) ? ' ' : ', ';
  const candidate = `${trimmed}${separator}${chip}`;
  if (candidate.length <= MAX_INSTRUCTION_LENGTH) {
    return candidate;
  }
  return current;
}

function DispositionModalDialog({
  letter,
  onClose,
  onSent,
}: {
  letter: DispositionModalLetterContext;
  onClose: () => void;
  onSent?: () => void;
}) {
  const router = useRouter();
  const todayJakartaIso = getTodayJakartaIso();

  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [isLoadingDepts, setIsLoadingDepts] = useState(true);
  const [deptLoadError, setDeptLoadError] = useState<string | null>(null);
  const [deptReloadToken, setDeptReloadToken] = useState(0);

  const [allSelected, setAllSelected] = useState(false);
  const [selectedDepartmentIds, setSelectedDepartmentIds] = useState<string[]>(
    []
  );
  const [recipientQuery, setRecipientQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const [instruction, setInstruction] = useState('');
  const [dueDate, setDueDate] = useState('');

  const [recipientError, setRecipientError] = useState<string | null>(null);
  const [instructionError, setInstructionError] = useState<string | null>(null);
  const [dueDateError, setDueDateError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const comboboxContainerRef = useRef<HTMLDivElement | null>(null);
  const recipientInputRef = useRef<HTMLInputElement | null>(null);
  const instructionRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/departments', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) => {
        const payload = (await response.json().catch(() => null)) as {
          departments?: DepartmentOption[];
          error?: string;
        } | null;

        if (!response.ok || !payload?.departments) {
          setDeptLoadError(payload?.error ?? 'Gagal memuat daftar bagian');
          setIsLoadingDepts(false);
          return;
        }

        setDepartments(payload.departments);
        setDeptLoadError(null);
        setIsLoadingDepts(false);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        setDeptLoadError('Gagal terhubung ke server saat memuat daftar bagian');
        setIsLoadingDepts(false);
      });

    return () => {
      controller.abort();
    };
  }, [deptReloadToken]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') {
        return;
      }
      event.preventDefault();
      event.stopPropagation();

      if (dropdownOpen) {
        setDropdownOpen(false);
        return;
      }
      if (!isSubmitting) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [dropdownOpen, isSubmitting, onClose]);

  useEffect(() => {
    if (!dropdownOpen) {
      return;
    }

    function handleClickOutside(event: MouseEvent) {
      if (
        comboboxContainerRef.current &&
        !comboboxContainerRef.current.contains(event.target as Node)
      ) {
        setDropdownOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [dropdownOpen]);

  const departmentMap = useMemo(() => {
    return new Map(departments.map((dept) => [dept.id, dept]));
  }, [departments]);

  const filteredDepartments = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) {
      return departments;
    }
    return departments.filter(
      (dept) =>
        dept.name.toLowerCase().includes(q) ||
        dept.picName.toLowerCase().includes(q)
    );
  }, [departments, recipientQuery]);

  const showAllOption = useMemo(() => {
    const q = recipientQuery.trim().toLowerCase();
    if (!q) {
      return true;
    }
    return 'semua bagian'.includes(q);
  }, [recipientQuery]);

  function handleSelectAllOption() {
    setRecipientError(null);
    setSubmitError(null);
    setAllSelected((prev) => {
      const next = !prev;
      if (next) {
        setSelectedDepartmentIds([]);
      }
      return next;
    });
    setRecipientQuery('');
    recipientInputRef.current?.focus();
  }

  function handleToggleDepartment(departmentId: string) {
    if (allSelected) {
      return;
    }
    setRecipientError(null);
    setSubmitError(null);
    setSelectedDepartmentIds((prev) =>
      prev.includes(departmentId)
        ? prev.filter((id) => id !== departmentId)
        : [...prev, departmentId]
    );
    setRecipientQuery('');
    recipientInputRef.current?.focus();
  }

  function handleRemoveDepartmentChip(departmentId: string) {
    setSelectedDepartmentIds((prev) =>
      prev.filter((id) => id !== departmentId)
    );
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setRecipientError(null);
    setInstructionError(null);
    setDueDateError(null);
    setSubmitError(null);

    const hasRecipient = allSelected || selectedDepartmentIds.length > 0;
    const trimmedInstruction = instruction.trim();

    let hasClientError = false;
    if (!hasRecipient) {
      setRecipientError('Pilih minimal 1 penerima / bagian');
      hasClientError = true;
    }

    if (!trimmedInstruction) {
      setInstructionError('Instruksi disposisi wajib diisi');
      hasClientError = true;
    } else if (trimmedInstruction.length > MAX_INSTRUCTION_LENGTH) {
      setInstructionError(
        `Instruksi disposisi maksimal ${MAX_INSTRUCTION_LENGTH} karakter`
      );
      hasClientError = true;
    }

    if (dueDate && dueDate < todayJakartaIso) {
      setDueDateError('Batas waktu tidak boleh lebih awal dari hari ini');
      hasClientError = true;
    }

    if (hasClientError) {
      return;
    }

    setIsSubmitting(true);

    try {
      const response = await fetch('/api/dispositions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          letterId: letter.id,
          recipientDepartmentIds: allSelected
            ? ['ALL']
            : selectedDepartmentIds,
          instruction: trimmedInstruction,
          dueDate: dueDate || null,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!response.ok) {
        setSubmitError(payload?.error ?? 'Gagal mengirim disposisi');
        setIsSubmitting(false);
        return;
      }

      window.dispatchEvent(new CustomEvent('earsip:dispositions-refresh'));
      router.refresh();
      onSent?.();
      onClose();
    } catch {
      setSubmitError('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="disposition-modal-title"
        className="flex max-h-[90vh] w-full max-w-[520px] flex-col rounded-2xl border border-[#e2e8f0] bg-white shadow-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[#e2e8f0] px-6 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Send className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2
                id="disposition-modal-title"
                className="text-base font-bold text-[#0f172a]"
              >
                Kirim Disposisi Surat
              </h2>
              <p className="mt-0.5 truncate text-xs font-semibold text-[#4338ca]">
                No. {letter.letterNumber}
              </p>
              <p className="mt-0.5 line-clamp-1 text-xs text-[#64748b]">
                {letter.title}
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
            aria-label="Tutup modal disposisi"
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          noValidate
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{submitError}</span>
              </div>
            )}

            <div ref={comboboxContainerRef} className="relative">
              <label
                htmlFor="disposition-recipient-search"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                Penerima / Bagian <span className="text-rose-600">*</span>
              </label>

              <div
                onClick={() => {
                  if (!isSubmitting) {
                    setDropdownOpen(true);
                    recipientInputRef.current?.focus();
                  }
                }}
                className={`min-h-[44px] w-full rounded-xl border bg-white px-3 py-2 transition-colors ${
                  recipientError
                    ? 'border-rose-400 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/15'
                    : 'border-[#e2e8f0] focus-within:border-[#4f46e5] focus-within:ring-2 focus-within:ring-[#4f46e5]/15'
                }`}
              >
                {(allSelected || selectedDepartmentIds.length > 0) && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {allSelected ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2.5 py-1 text-xs font-semibold text-[#4338ca]">
                        <Users className="h-3 w-3" aria-hidden="true" />
                        <span>Semua Bagian</span>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setAllSelected(false);
                          }}
                          disabled={isSubmitting}
                          aria-label="Hapus Semua Bagian"
                          className="cursor-pointer rounded-full p-0.5 text-[#4338ca] transition-colors hover:bg-white/70"
                        >
                          <X className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </span>
                    ) : (
                      selectedDepartmentIds.map((deptId) => {
                        const dept = departmentMap.get(deptId);
                        if (!dept) {
                          return null;
                        }
                        return (
                          <span
                            key={deptId}
                            className="inline-flex items-center gap-1 rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2.5 py-1 text-xs font-semibold text-[#4338ca]"
                          >
                            <span>{dept.name}</span>
                            <button
                              type="button"
                              onClick={(event) => {
                                event.stopPropagation();
                                handleRemoveDepartmentChip(deptId);
                              }}
                              disabled={isSubmitting}
                              aria-label={`Hapus ${dept.name}`}
                              className="cursor-pointer rounded-full p-0.5 text-[#4338ca] transition-colors hover:bg-white/70"
                            >
                              <X className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </span>
                        );
                      })
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <input
                    ref={recipientInputRef}
                    id="disposition-recipient-search"
                    type="text"
                    value={recipientQuery}
                    onFocus={() => setDropdownOpen(true)}
                    onChange={(event) => {
                      setRecipientQuery(event.target.value);
                      setDropdownOpen(true);
                    }}
                    onKeyDown={(event) => {
                      // No option is keyboard-highlighted in this combobox, so Enter
                      // must never submit the surrounding form.
                      if (event.key === 'Enter') {
                        event.preventDefault();
                      }
                    }}
                    disabled={isSubmitting}
                    placeholder={
                      allSelected
                        ? 'Semua Bagian dipilih (hapus chip untuk memilih sebagian)'
                        : 'Cari nama bagian atau pejabat PIC...'
                    }
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={dropdownOpen}
                    aria-controls="disposition-recipient-listbox"
                    aria-invalid={Boolean(recipientError)}
                    className="w-full bg-transparent text-sm text-[#0f172a] placeholder:text-[#94a3b8] focus:outline-none disabled:cursor-not-allowed"
                  />
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      setDropdownOpen((prev) => !prev);
                    }}
                    disabled={isSubmitting}
                    aria-label="Buka daftar bagian penerima"
                    className="cursor-pointer rounded p-1 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                  >
                    <ChevronDown
                      className={`h-4 w-4 transition-transform ${dropdownOpen ? 'rotate-180' : ''}`}
                      aria-hidden="true"
                    />
                  </button>
                </div>
              </div>

              {dropdownOpen && (
                <div
                  id="disposition-recipient-listbox"
                  role="listbox"
                  aria-multiselectable="true"
                  className="absolute z-20 mt-1.5 max-h-56 w-full overflow-y-auto rounded-xl border border-[#e2e8f0] bg-white p-1.5 shadow-lg"
                >
                  {isLoadingDepts ? (
                    <div className="flex items-center justify-center gap-2 py-5 text-xs text-[#64748b]">
                      <Loader2
                        className="h-4 w-4 animate-spin text-[#4f46e5]"
                        aria-hidden="true"
                      />
                      <span>Memuat daftar bagian...</span>
                    </div>
                  ) : deptLoadError ? (
                    <div className="space-y-2 p-3 text-center">
                      <p className="text-xs font-medium text-rose-600">
                        {deptLoadError}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setIsLoadingDepts(true);
                          setDeptLoadError(null);
                          setDeptReloadToken((n) => n + 1);
                        }}
                        className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[#e2e8f0] bg-white px-2.5 py-1 text-xs font-semibold text-[#0f172a] hover:bg-[#f8fafc]"
                      >
                        <RotateCw className="h-3 w-3" aria-hidden="true" />
                        <span>Muat ulang</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {showAllOption && (
                        <button
                          type="button"
                          role="option"
                          aria-selected={allSelected}
                          onClick={handleSelectAllOption}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                            allSelected
                              ? 'bg-[#eef2ff] font-semibold text-[#4338ca]'
                              : 'font-semibold text-[#0f172a] hover:bg-[#f8fafc]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <Users
                              className="h-3.5 w-3.5 text-[#4f46e5]"
                              aria-hidden="true"
                            />
                            <span>Semua Bagian</span>
                          </div>
                          {allSelected && (
                            <Check
                              className="h-3.5 w-3.5 text-[#4f46e5]"
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      )}

                      {showAllOption && filteredDepartments.length > 0 && (
                        <div className="my-1 border-t border-[#e2e8f0]" />
                      )}

                      {filteredDepartments.length === 0 ? (
                        <p className="px-3 py-4 text-center text-xs text-[#64748b]">
                          Bagian tidak ditemukan.
                        </p>
                      ) : (
                        filteredDepartments.map((dept) => {
                          const isSelected = selectedDepartmentIds.includes(
                            dept.id
                          );
                          const isDisabled = allSelected;

                          return (
                            <button
                              key={dept.id}
                              type="button"
                              role="option"
                              aria-selected={allSelected || isSelected}
                              aria-disabled={isDisabled}
                              disabled={isDisabled}
                              onClick={() => handleToggleDepartment(dept.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                                isDisabled
                                  ? 'cursor-not-allowed text-[#94a3b8] opacity-60'
                                  : isSelected
                                    ? 'cursor-pointer bg-[#eef2ff] font-semibold text-[#4338ca]'
                                    : 'cursor-pointer text-[#0f172a] hover:bg-[#f8fafc]'
                              }`}
                            >
                              <span className="truncate">
                                {dept.name} — {dept.picName}
                              </span>
                              {(allSelected || isSelected) && (
                                <Check
                                  className="h-3.5 w-3.5 shrink-0 text-[#4f46e5]"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })
                      )}
                    </>
                  )}
                </div>
              )}

              {recipientError && (
                <p
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{recipientError}</span>
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="disposition-instruction-input"
                  className="text-xs font-semibold text-[#0f172a]"
                >
                  Instruksi Singkat <span className="text-rose-600">*</span>
                </label>
                <span
                  className={`text-[11px] font-semibold tabular-nums ${
                    instruction.length >= MAX_INSTRUCTION_LENGTH
                      ? 'text-amber-600'
                      : 'text-[#64748b]'
                  }`}
                >
                  {instruction.length}/{MAX_INSTRUCTION_LENGTH}
                </span>
              </div>

              <div className="mb-2 flex flex-wrap gap-1.5">
                {QUICK_INSTRUCTION_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setInstructionError(null);
                      setSubmitError(null);
                      setInstruction((prev) =>
                        appendInstructionChip(prev, chip)
                      );
                      instructionRef.current?.focus();
                    }}
                    className="cursor-pointer rounded-full border border-[#e2e8f0] bg-[#f8fafc] px-2.5 py-1 text-[11px] font-semibold text-[#475569] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] hover:text-[#4338ca] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + {chip}
                  </button>
                ))}
              </div>

              <textarea
                ref={instructionRef}
                id="disposition-instruction-input"
                name="instruction"
                rows={3}
                required
                maxLength={MAX_INSTRUCTION_LENGTH}
                value={instruction}
                onChange={(event) => {
                  setInstruction(
                    event.target.value.slice(0, MAX_INSTRUCTION_LENGTH)
                  );
                  if (instructionError) {
                    setInstructionError(null);
                  }
                  if (submitError) {
                    setSubmitError(null);
                  }
                }}
                disabled={isSubmitting}
                placeholder="Tuliskan instruksi tindak lanjut untuk penerima disposisi..."
                aria-invalid={Boolean(instructionError)}
                className={`w-full resize-none rounded-xl border bg-white px-3.5 py-2.5 text-sm text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                  instructionError
                    ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                    : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                }`}
              />

              {instructionError && (
                <p
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{instructionError}</span>
                </p>
              )}
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label
                  htmlFor="disposition-due-date"
                  className="text-xs font-semibold text-[#0f172a]"
                >
                  Batas Waktu{' '}
                  <span className="font-normal text-[#64748b]">(opsional)</span>
                </label>
                {dueDate && (
                  <button
                    type="button"
                    onClick={() => {
                      setDueDate('');
                      setDueDateError(null);
                    }}
                    disabled={isSubmitting}
                    className="cursor-pointer text-[11px] font-semibold text-[#64748b] hover:text-[#0f172a]"
                  >
                    Hapus tanggal
                  </button>
                )}
              </div>

              <div className="relative">
                <Calendar
                  className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#94a3b8]"
                  aria-hidden="true"
                />
                <input
                  id="disposition-due-date"
                  name="dueDate"
                  type="date"
                  min={todayJakartaIso}
                  value={dueDate}
                  onChange={(event) => {
                    setDueDate(event.target.value);
                    if (dueDateError) {
                      setDueDateError(null);
                    }
                    if (submitError) {
                      setSubmitError(null);
                    }
                  }}
                  disabled={isSubmitting}
                  aria-invalid={Boolean(dueDateError)}
                  className={`w-full rounded-xl border bg-white py-2.5 pr-3.5 pl-10 text-sm text-[#0f172a] transition-colors focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] ${
                    dueDateError
                      ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-500/15'
                      : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
                  }`}
                />
              </div>

              {dueDateError && (
                <p
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-rose-600"
                >
                  <AlertCircle
                    className="h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>{dueDateError}</span>
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-6 py-4">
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
              {isSubmitting ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isSubmitting ? 'Mengirim...' : 'Kirim Disposisi'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * 520px modal for sending multi-recipient dispositions on an active Surat Masuk (`FR-014`).
 */
export function DispositionModal({
  open,
  letter,
  onClose,
  onSent,
}: DispositionModalProps) {
  if (!open || !letter) {
    return null;
  }

  return (
    <DispositionModalDialog
      key={letter.id}
      letter={letter}
      onClose={onClose}
      onSent={onSent}
    />
  );
}
