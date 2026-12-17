'use client';

import { useCallback, useEffect, useState } from 'react';
import { HardDrive } from 'lucide-react';

type StorageQuotaResponse = {
  connected: boolean;
  unavailable?: boolean;
  accountEmail: string | null;
  rootFolder: string;
  usedBytes: number;
  totalBytes: number;
  percent: number;
  lastSyncedAt: string | null;
};

type QuotaState =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | {
      status: 'ready';
      usedGbText: string;
      totalGbText: string;
      percentText: string;
      percentValue: number;
    };

const BYTES_PER_GB = 1024 ** 3;

function formatGbUsed(bytes: number): string {
  const gb = bytes / BYTES_PER_GB;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(gb);
}

function formatGbTotal(bytes: number): string {
  const gb = bytes / BYTES_PER_GB;
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 1,
  }).format(gb);
}

function formatPercent(percent: number): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 1,
  }).format(percent);
}

export function QuotaWidget() {
  const [state, setState] = useState<QuotaState>({ status: 'loading' });

  const fetchQuota = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch('/api/storage/quota', {
        method: 'GET',
        cache: 'no-store',
        signal,
      });

      if (!response.ok) {
        setState({ status: 'unavailable' });
        return;
      }

      const data = (await response.json()) as StorageQuotaResponse;
      if (data.unavailable || !data.connected || data.totalBytes <= 0) {
        setState({ status: 'unavailable' });
        return;
      }

      const clampedPercent = Math.max(0, Math.min(100, data.percent));
      setState({
        status: 'ready',
        usedGbText: formatGbUsed(data.usedBytes),
        totalGbText: formatGbTotal(data.totalBytes),
        percentText: formatPercent(clampedPercent),
        percentValue: clampedPercent,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return;
      }
      setState({ status: 'unavailable' });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const initialTimer = window.setTimeout(() => {
      void fetchQuota(controller.signal);
    }, 0);

    function handleRefresh() {
      void fetchQuota();
    }

    window.addEventListener('earsip:quota-refresh', handleRefresh);
    return () => {
      window.clearTimeout(initialTimer);
      controller.abort();
      window.removeEventListener('earsip:quota-refresh', handleRefresh);
    };
  }, [fetchQuota]);

  const barColorClass =
    state.status === 'ready' && state.percentValue >= 95
      ? 'bg-rose-500'
      : state.status === 'ready' && state.percentValue >= 80
        ? 'bg-amber-500'
        : 'bg-[#4f46e5]';

  return (
    <div className="rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0f172a]">
          <HardDrive
            className="h-3.5 w-3.5 text-[#4f46e5]"
            aria-hidden="true"
          />
          <span>Google Drive</span>
        </div>
        {state.status === 'ready' && (
          <span className="text-[11px] font-semibold text-[#475569]">
            {state.percentText}%
          </span>
        )}
      </div>

      {state.status === 'loading' && (
        <div className="mt-2.5 space-y-2">
          <div className="h-1.5 w-full animate-pulse rounded-full bg-[#e2e8f0]" />
          <div className="h-3 w-32 animate-pulse rounded bg-[#e2e8f0]" />
        </div>
      )}

      {state.status === 'unavailable' && (
        <p className="mt-2 text-[11px] font-medium text-[#64748b]">
          Kuota tidak tersedia
        </p>
      )}

      {state.status === 'ready' && (
        <>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#e2e8f0]">
            <div
              className={`h-full rounded-full transition-all duration-300 ${barColorClass}`}
              style={{ width: `${state.percentValue}%` }}
            />
          </div>
          <p className="mt-2 text-[11px] font-medium text-[#64748b]">
            {state.usedGbText} GB dari {state.totalGbText} GB terpakai
          </p>
        </>
      )}
    </div>
  );
}
