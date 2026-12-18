'use client';

import { useState } from 'react';
import {
  AlertCircle,
  FlaskConical,
  Info,
  Loader2,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';

export const MAX_AI_DATE_PROMPT_LENGTH = 1000;

export type AiDatePromptCardProps = {
  prompt: string;
  defaultPrompt: string;
  savedPrompt: string;
  onChange: (nextPrompt: string) => void;
  validationError?: string | null;
  disabled?: boolean;
};

type TestNotice = {
  tone: 'info' | 'success' | 'error';
  message: string;
};

export function AiDatePromptCard({
  prompt,
  defaultPrompt,
  savedPrompt,
  onChange,
  validationError,
  disabled = false,
}: AiDatePromptCardProps) {
  const [isTesting, setIsTesting] = useState(false);
  const [testNotice, setTestNotice] = useState<TestNotice | null>(null);

  const isDirty = prompt !== savedPrompt;
  const isAtDefault = prompt === defaultPrompt;
  const charCount = prompt.length;

  async function handleTestAiPrompt() {
    if (isTesting || disabled) {
      return;
    }

    setIsTesting(true);
    setTestNotice(null);

    try {
      const response = await fetch('/api/settings/ai-test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt }),
      });

      const payload = (await response.json().catch(() => null)) as {
        status?: string;
        message?: string;
        error?: string;
      } | null;

      if (payload?.status === 'COMING_SOON' || response.status === 501) {
        setTestNotice({
          tone: 'info',
          message:
            payload?.message ??
            'Fitur AI Pembaca Tanggal Surat segera aktif pada versi V1',
        });
        return;
      }

      if (!response.ok) {
        setTestNotice({
          tone: 'error',
          message: payload?.error ?? 'Gagal menguji AI Pembaca Tanggal Surat',
        });
        return;
      }

      setTestNotice({
        tone: 'success',
        message:
          payload?.message ?? 'Uji coba AI Pembaca Tanggal Surat berhasil.',
      });
    } catch {
      setTestNotice({
        tone: 'error',
        message: 'Gagal terhubung ke server saat menguji prompt AI.',
      });
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <section
      aria-labelledby="ai-date-prompt-heading"
      className="flex h-full flex-col justify-between rounded-2xl border border-[#e2e8f0] bg-white p-5 shadow-2xs"
    >
      <div>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Sparkles className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="ai-date-prompt-heading"
                  className="text-base font-bold text-[#0f172a]"
                >
                  AI Pembaca Tanggal Surat
                </h2>
                <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Segera aktif
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Instruksi AI untuk mengekstrak tanggal surat otomatis pada
                tombol AI scan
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
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <label
              htmlFor="ai-date-prompt-textarea"
              className="text-xs font-semibold text-[#0f172a]"
            >
              Prompt AI
            </label>
            <span
              className={`text-[11px] font-semibold tabular-nums ${
                charCount >= MAX_AI_DATE_PROMPT_LENGTH
                  ? 'text-rose-600'
                  : charCount >= 900
                    ? 'text-amber-600'
                    : 'text-[#64748b]'
              }`}
            >
              {charCount}/{MAX_AI_DATE_PROMPT_LENGTH}
            </span>
          </div>

          <textarea
            id="ai-date-prompt-textarea"
            rows={4}
            maxLength={MAX_AI_DATE_PROMPT_LENGTH}
            value={prompt}
            disabled={disabled}
            onChange={(event) =>
              onChange(
                event.target.value.slice(0, MAX_AI_DATE_PROMPT_LENGTH)
              )
            }
            placeholder="Masukkan instruksi pembacaan tanggal surat untuk AI..."
            aria-invalid={Boolean(validationError)}
            className={`w-full resize-y rounded-xl border bg-[#f8fafc] px-3.5 py-2.5 text-xs leading-relaxed text-[#0f172a] placeholder:text-[#94a3b8] transition-colors focus:bg-white focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
              validationError
                ? 'border-rose-300 focus:border-rose-500 focus:ring-rose-500/15'
                : 'border-[#e2e8f0] focus:border-[#4f46e5] focus:ring-[#4f46e5]/15'
            }`}
          />

          {validationError && (
            <p
              role="alert"
              className="mt-1.5 text-xs font-medium text-rose-600"
            >
              {validationError}
            </p>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {testNotice && (
          <div
            role={testNotice.tone === 'error' ? 'alert' : 'status'}
            className={`flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
              testNotice.tone === 'error'
                ? 'border-rose-200 bg-rose-50 text-rose-800'
                : testNotice.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-[#c7d2fe] bg-[#eef2ff] text-[#312e81]'
            }`}
          >
            <div className="flex items-start gap-2">
              {testNotice.tone === 'error' ? (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <Info
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              )}
              <span>{testNotice.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setTestNotice(null)}
              aria-label="Tutup pemberitahuan uji AI"
              className="cursor-pointer rounded p-0.5 hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onChange(defaultPrompt)}
            disabled={disabled || isAtDefault}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#e2e8f0] bg-white px-3.5 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f8fafc] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kembalikan default</span>
          </button>

          <button
            type="button"
            onClick={handleTestAiPrompt}
            disabled={disabled || isTesting}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-3.5 py-2 text-xs font-semibold text-[#4338ca] transition-colors hover:bg-[#e0e7ff] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>
              {isTesting ? 'Menguji...' : 'Uji dengan contoh surat'}
            </span>
          </button>
        </div>
      </div>
    </section>
  );
}
