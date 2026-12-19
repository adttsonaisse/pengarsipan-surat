import { Suspense } from 'react';
import { FileArchive } from 'lucide-react';
import { LoginForm } from './LoginForm';

function LoginFormFallback() {
  return (
    <div className="space-y-4">
      <div className="h-10 w-full animate-pulse rounded-xl bg-[#f1f5f9]" />
      <div className="h-10 w-full animate-pulse rounded-xl bg-[#f1f5f9]" />
      <div className="h-11 w-full animate-pulse rounded-xl bg-[#e2e8f0]" />
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-4 py-12">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#e2e8f0] bg-white p-8 shadow-sm">
        <div className="mb-7 flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#4f46e5] text-white shadow-xs">
            <FileArchive className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-[#0f172a]">
              e-Arsip
            </h1>
            <p className="text-xs font-medium text-[#64748b]">
              Pengarsipan Surat
            </p>
          </div>
        </div>

        <div className="mb-6">
          <h2 className="text-xl font-bold tracking-tight text-[#0f172a]">
            Masuk ke akun Anda
          </h2>
          <p className="mt-1 text-sm text-[#64748b]">
            Kelola arsip surat masuk, surat keluar, dan disposisi instansi.
          </p>
        </div>

        <Suspense fallback={<LoginFormFallback />}>
          <LoginForm />
        </Suspense>

        <p className="mt-6 border-t border-[#e2e8f0] pt-4 text-center text-xs leading-relaxed text-[#64748b]">
          Gunakan akun resmi instansi Anda. Hubungi Administrator apabila
          mengalami kendala akses.
        </p>
      </div>
    </div>
  );
}
