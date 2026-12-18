'use client';

import { HardDriveUpload, Minus, Plus } from 'lucide-react';

export const MIN_UPLOAD_LIMIT_MB = 1;
export const MAX_UPLOAD_LIMIT_MB = 100;

export type UploadLimitCardProps = {
  valueText: string;
  savedValue: number;
  onChange: (nextValueText: string) => void;
  validationError?: string | null;
  disabled?: boolean;
};

/**
 * Parses a positive integer upload size in MB within the allowed 1..100 range.
 */
export function parseValidUploadLimitMb(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const num = Number(trimmed);
  if (
    !Number.isInteger(num) ||
    num < MIN_UPLOAD_LIMIT_MB ||
    num > MAX_UPLOAD_LIMIT_MB
  ) {
    return null;
  }
  return num;
}

export function UploadLimitCard({
  valueText,
  savedValue,
  onChange,
  validationError,
  disabled = false,
}: UploadLimitCardProps) {
  const parsedValue = parseValidUploadLimitMb(valueText);
  const effectiveBase = parsedValue ?? savedValue;
  const isDirty = parsedValue !== savedValue;

  function handleStep(delta: number) {
    const next = Math.max(
      MIN_UPLOAD_LIMIT_MB,
      Math.min(MAX_UPLOAD_LIMIT_MB, effectiveBase + delta)
    );
    onChange(String(next));
  }

  return (
    <section
      aria-labelledby="upload-limit-heading"
      className="flex h-full flex-col justify-between rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
    >
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <HardDriveUpload className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2
                id="upload-limit-heading"
                className="text-base font-bold text-[#0f172a]"
              >
                Upload File
              </h2>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Batas maksimal ukuran berkas PDF &amp; JPG per file
              </p>
            </div>
          </div>

          {isDirty && (
            <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              Diubah
            </span>
          )}
        </div>

        <div className="mt-5">
          <label
            htmlFor="max-upload-size-input"
            className="mb-2 block text-xs font-semibold text-[#0f172a]"
          >
            Batas ukuran upload
          </label>

          <div className="inline-flex items-stretch overflow-hidden rounded-xl border border-[#e2e8f0] bg-white focus-within:border-[#4f46e5] focus-within:ring-2 focus-within:ring-[#4f46e5]/15">
            <button
              type="button"
              onClick={() => handleStep(-1)}
              disabled={
                disabled ||
                (parsedValue !== null && parsedValue <= MIN_UPLOAD_LIMIT_MB)
              }
              aria-label="Kurangi batas ukuran upload"
              className="flex h-10 w-10 cursor-pointer items-center justify-center border-r border-[#e2e8f0] bg-[#f8fafc] text-[#475569] transition-colors hover:bg-[#eef2ff] hover:text-[#4338ca] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>

            <input
              id="max-upload-size-input"
              type="number"
              inputMode="numeric"
              min={MIN_UPLOAD_LIMIT_MB}
              max={MAX_UPLOAD_LIMIT_MB}
              step={1}
              value={valueText}
              disabled={disabled}
              onChange={(event) => onChange(event.target.value)}
              aria-invalid={Boolean(validationError)}
              aria-describedby="upload-limit-hint"
              className="h-10 w-20 [appearance:textfield] bg-white px-2 text-center text-sm font-bold text-[#0f172a] tabular-nums focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f8fafc] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />

            <span className="flex h-10 items-center border-l border-[#e2e8f0] bg-[#f8fafc] px-3 text-xs font-bold text-[#64748b]">
              MB
            </span>

            <button
              type="button"
              onClick={() => handleStep(1)}
              disabled={
                disabled ||
                (parsedValue !== null && parsedValue >= MAX_UPLOAD_LIMIT_MB)
              }
              aria-label="Tambah batas ukuran upload"
              className="flex h-10 w-10 cursor-pointer items-center justify-center border-l border-[#e2e8f0] bg-[#f8fafc] text-[#475569] transition-colors hover:bg-[#eef2ff] hover:text-[#4338ca] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {validationError && (
            <p
              role="alert"
              className="mt-2 text-xs font-medium text-rose-600"
            >
              {validationError}
            </p>
          )}
        </div>
      </div>

      <p
        id="upload-limit-hint"
        className="mt-4 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#64748b]"
      >
        Rentang yang diizinkan <span className="font-semibold text-[#0f172a]">1–100 MB</span>{' '}
        (default 25 MB). Berlaku seragam pada Modal Upload, Arsip Surat, dan
        Dokumen Lain.
      </p>
    </section>
  );
}
