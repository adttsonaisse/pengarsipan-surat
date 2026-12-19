'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import type { UserRole } from '@/db/schema';
import type {
  DepartmentItem,
  UserItem,
} from '@/lib/admin/users-departments';

export type UsersAndDepartmentsPanelProps = {
  currentUserId: string;
  initialUsers: UserItem[];
  initialDepartments: DepartmentItem[];
  onNotify: (toast: { type: 'success' | 'error'; message: string }) => void;
  onDataChanged?: () => void;
};

const ROLE_OPTIONS: ReadonlyArray<{
  value: UserRole;
  label: string;
  badgeClass: string;
}> = [
  {
    value: 'ADMIN',
    label: 'Admin',
    badgeClass: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  },
  {
    value: 'STAF_TU',
    label: 'Staf Tata Usaha',
    badgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  {
    value: 'PIMPINAN',
    label: 'Pimpinan',
    badgeClass: 'border-amber-200 bg-amber-50 text-amber-800',
  },
  {
    value: 'BAGIAN',
    label: 'Bagian / Unit',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
];

function getRoleMeta(role: UserRole) {
  return (
    ROLE_OPTIONS.find((item) => item.value === role) ?? {
      value: role,
      label: role,
      badgeClass: 'border-[#e2e8f0] bg-[#f8fafc] text-[#475569]',
    }
  );
}

function sortUsersAlphabetically(items: UserItem[]): UserItem[] {
  return [...items].sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'));
}

function sortDepartmentsAlphabetically(
  items: DepartmentItem[]
): DepartmentItem[] {
  return [...items].sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

function AdminModalShell({
  titleId,
  title,
  subtitle,
  icon,
  iconBgClass = 'bg-[#eef2ff] text-[#4f46e5]',
  maxWidthClass = 'max-w-md',
  closeLabel,
  isBusy,
  onClose,
  children,
}: {
  titleId: string;
  title: string;
  subtitle: string;
  icon: ReactNode;
  iconBgClass?: string;
  maxWidthClass?: string;
  closeLabel: string;
  isBusy: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        if (!isBusy) {
          onClose();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [isBusy, onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[1px]"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`max-h-[90vh] w-full overflow-y-auto rounded-2xl border border-[#e2e8f0] bg-white shadow-xl ${maxWidthClass}`}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBgClass}`}
            >
              {icon}
            </div>
            <div>
              <h3 id={titleId} className="text-sm font-bold text-[#0f172a]">
                {title}
              </h3>
              <p className="text-xs text-[#64748b]">{subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label={closeLabel}
            className="cursor-pointer rounded-lg p-1.5 text-[#64748b] hover:bg-[#f1f5f9] hover:text-[#0f172a] disabled:cursor-not-allowed disabled:opacity-50"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {children}
      </div>
    </div>
  );
}

function UserFormModal({
  mode,
  user,
  departments,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  user: UserItem | null;
  departments: DepartmentItem[];
  onClose: () => void;
  onSaved: (savedUser: UserItem, mode: 'create' | 'edit') => void;
}) {
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [jobTitle, setJobTitle] = useState(user?.jobTitle ?? '');
  const [role, setRole] = useState<UserRole>(user?.role ?? 'STAF_TU');
  const [departmentId, setDepartmentId] = useState(user?.departmentId ?? '');
  const [isActive, setIsActive] = useState(user?.isActive ?? true);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleanedFullName = fullName.trim().replace(/\s+/g, ' ');
    const cleanedEmail = email.trim().toLowerCase();
    const cleanedJobTitle = jobTitle.trim().replace(/\s+/g, ' ');

    if (!cleanedFullName) {
      setErrorMessage('Nama lengkap wajib diisi');
      return;
    }
    if (!cleanedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanedEmail)) {
      setErrorMessage('Format email tidak valid');
      return;
    }
    if (mode === 'create' && password.length < 8) {
      setErrorMessage('Kata sandi wajib minimal 8 karakter');
      return;
    }
    if (mode === 'edit' && password.length > 0 && password.length < 8) {
      setErrorMessage('Kata sandi baru minimal 8 karakter');
      return;
    }
    if (!cleanedJobTitle) {
      setErrorMessage('Jabatan wajib diisi');
      return;
    }
    if (role === 'BAGIAN' && !departmentId) {
      setErrorMessage('Bagian wajib dipilih untuk peran BAGIAN');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const endpoint =
        mode === 'create'
          ? '/api/admin/users'
          : `/api/admin/users/${user?.id}`;
      const method = mode === 'create' ? 'POST' : 'PATCH';

      const requestBody: Record<string, unknown> = {
        fullName: cleanedFullName,
        email: cleanedEmail,
        jobTitle: cleanedJobTitle,
        role,
        departmentId: role === 'BAGIAN' ? departmentId : null,
        isActive,
      };

      if (mode === 'create' || password.length > 0) {
        requestBody.password = password;
      }

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const payload = (await response.json().catch(() => null)) as {
        user?: UserItem;
        error?: string;
      } | null;

      if (!response.ok || !payload?.user) {
        setErrorMessage(
          payload?.error ??
            (mode === 'create'
              ? 'Gagal menambahkan pengguna'
              : 'Gagal memperbarui pengguna')
        );
        setIsSubmitting(false);
        return;
      }

      onSaved(payload.user, mode);
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  }

  return (
    <AdminModalShell
      titleId="user-form-modal-title"
      title={mode === 'create' ? 'Tambah Pengguna' : 'Edit Pengguna'}
      subtitle={
        mode === 'create'
          ? 'Buat akun pengguna baru dengan peran dan bagian kerja'
          : 'Perbarui profil, peran, status aktif, atau atur ulang kata sandi'
      }
      icon={<UserPlus className="h-4.5 w-4.5" aria-hidden="true" />}
      maxWidthClass="max-w-lg"
      closeLabel="Tutup modal pengguna"
      isBusy={isSubmitting}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate>
          <div className="space-y-4 px-5 py-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="user-fullname-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Nama Lengkap <span className="text-rose-600">*</span>
                </label>
                <input
                  ref={nameInputRef}
                  id="user-fullname-input"
                  type="text"
                  maxLength={150}
                  value={fullName}
                  disabled={isSubmitting}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Contoh: Rina Setiawati"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="user-email-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Email <span className="text-rose-600">*</span>
                </label>
                <input
                  id="user-email-input"
                  type="email"
                  maxLength={255}
                  value={email}
                  disabled={isSubmitting}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nama@instansi.go.id"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="user-jobtitle-input"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Jabatan <span className="text-rose-600">*</span>
                </label>
                <input
                  id="user-jobtitle-input"
                  type="text"
                  maxLength={150}
                  value={jobTitle}
                  disabled={isSubmitting}
                  onChange={(event) => setJobTitle(event.target.value)}
                  placeholder="Contoh: Staf Tata Usaha"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
                />
              </div>

              <div>
                <label
                  htmlFor="user-role-select"
                  className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
                >
                  Peran <span className="text-rose-600">*</span>
                </label>
                <select
                  id="user-role-select"
                  value={role}
                  disabled={isSubmitting}
                  onChange={(event) => {
                    const nextRole = event.target.value as UserRole;
                    setRole(nextRole);
                    if (nextRole !== 'BAGIAN') {
                      setDepartmentId('');
                    }
                  }}
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-medium text-[#0f172a] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="user-department-select"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                Bagian / Unit{' '}
                {role === 'BAGIAN' && (
                  <span className="text-rose-600">*</span>
                )}
              </label>
              <select
                id="user-department-select"
                value={role === 'BAGIAN' ? departmentId : ''}
                disabled={isSubmitting || role !== 'BAGIAN'}
                onChange={(event) => setDepartmentId(event.target.value)}
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs font-medium text-[#0f172a] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:cursor-not-allowed disabled:bg-[#f1f5f9] disabled:text-[#64748b]"
              >
                <option value="">
                  {role === 'BAGIAN'
                    ? '-- Pilih Bagian / Unit --'
                    : 'Tidak diperlukan untuk peran ini'}
                </option>
                {departments.map((dept) => (
                  <option key={dept.id} value={dept.id}>
                    {dept.name} (PIC: {dept.picName})
                  </option>
                ))}
              </select>
              {role === 'BAGIAN' && departments.length === 0 && (
                <p className="mt-1 text-[11px] font-medium text-amber-700">
                  Belum ada data Bagian. Tambahkan Bagian terlebih dahulu.
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="user-password-input"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                {mode === 'create'
                  ? 'Kata Sandi'
                  : 'Reset Kata Sandi (Opsional)'}{' '}
                {mode === 'create' && (
                  <span className="text-rose-600">*</span>
                )}
              </label>
              <div className="relative">
                <input
                  id="user-password-input"
                  type={showPassword ? 'text' : 'password'}
                  maxLength={128}
                  value={password}
                  disabled={isSubmitting}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={
                    mode === 'create'
                      ? 'Minimal 8 karakter'
                      : 'Kosongkan jika tidak ingin mengubah kata sandi'
                  }
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2 pr-10 pl-3 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword
                      ? 'Sembunyikan kata sandi'
                      : 'Tampilkan kata sandi'
                  }
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-1 text-[#64748b] hover:bg-[#e2e8f0] hover:text-[#0f172a]"
                >
                  {showPassword ? (
                    <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
              {mode === 'edit' && (
                <p className="mt-1 text-[11px] text-[#64748b]">
                  Mengisi kata sandi baru atau menonaktifkan akun akan otomatis
                  mencabut sesi aktif pengguna tersebut.
                </p>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2.5">
              <div>
                <span className="block text-xs font-semibold text-[#0f172a]">
                  Status Akun Aktif
                </span>
                <span className="block text-[11px] text-[#64748b]">
                  Pengguna nonaktif tidak dapat masuk ke sistem
                </span>
              </div>
              <input
                type="checkbox"
                checked={isActive}
                disabled={isSubmitting}
                onChange={(event) => setIsActive(event.target.checked)}
                className="h-4 w-4 rounded border-[#cbd5e1] text-[#4f46e5] focus:ring-[#4f46e5]"
              />
            </label>
          </div>

          <div className="flex items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] disabled:cursor-not-allowed disabled:opacity-60"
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
                  : mode === 'create'
                    ? 'Tambah Pengguna'
                    : 'Simpan Pengguna'}
              </span>
            </button>
          </div>
        </form>
    </AdminModalShell>
  );
}

function DepartmentFormModal({
  mode,
  department,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  department: DepartmentItem | null;
  onClose: () => void;
  onSaved: (savedDepartment: DepartmentItem, mode: 'create' | 'edit') => void;
}) {
  const [name, setName] = useState(department?.name ?? '');
  const [picName, setPicName] = useState(department?.picName ?? '');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    nameInputRef.current?.focus();
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleanedName = name.trim().replace(/\s+/g, ' ');
    const cleanedPicName = picName.trim().replace(/\s+/g, ' ');

    if (!cleanedName) {
      setErrorMessage('Nama bagian wajib diisi');
      return;
    }
    if (!cleanedPicName) {
      setErrorMessage('Nama pejabat PIC wajib diisi');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const endpoint =
        mode === 'create'
          ? '/api/admin/departments'
          : `/api/admin/departments/${department?.id}`;
      const method = mode === 'create' ? 'POST' : 'PATCH';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanedName,
          picName: cleanedPicName,
        }),
      });

      const payload = (await response.json().catch(() => null)) as {
        department?: DepartmentItem;
        error?: string;
      } | null;

      if (!response.ok || !payload?.department) {
        setErrorMessage(
          payload?.error ??
            (mode === 'create'
              ? 'Gagal menambahkan bagian'
              : 'Gagal memperbarui bagian')
        );
        setIsSubmitting(false);
        return;
      }

      onSaved(payload.department, mode);
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server. Silakan coba lagi.');
      setIsSubmitting(false);
    }
  }

  return (
    <AdminModalShell
      titleId="dept-form-modal-title"
      title={mode === 'create' ? 'Tambah Bagian' : 'Edit Bagian'}
      subtitle="Master unit kerja penerima disposisi surat masuk"
      icon={<Building2 className="h-4.5 w-4.5" aria-hidden="true" />}
      closeLabel="Tutup modal bagian"
      isBusy={isSubmitting}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate>
          <div className="space-y-4 px-5 py-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="dept-name-input"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                Nama Bagian <span className="text-rose-600">*</span>
              </label>
              <input
                ref={nameInputRef}
                id="dept-name-input"
                type="text"
                maxLength={150}
                value={name}
                disabled={isSubmitting}
                onChange={(event) => setName(event.target.value)}
                placeholder="Contoh: Bagian Kepegawaian"
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
              />
            </div>

            <div>
              <label
                htmlFor="dept-pic-input"
                className="mb-1.5 block text-xs font-semibold text-[#0f172a]"
              >
                Nama Pejabat PIC <span className="text-rose-600">*</span>
              </label>
              <input
                id="dept-pic-input"
                type="text"
                maxLength={150}
                value={picName}
                disabled={isSubmitting}
                onChange={(event) => setPicName(event.target.value)}
                placeholder="Contoh: Siti Rahma"
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] px-3 py-2 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="cursor-pointer rounded-xl border border-[#e2e8f0] bg-white px-4 py-2 text-xs font-semibold text-[#475569] transition-colors hover:bg-[#f1f5f9] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca] disabled:cursor-not-allowed disabled:opacity-60"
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
                  : mode === 'create'
                    ? 'Tambah Bagian'
                    : 'Simpan Bagian'}
              </span>
            </button>
          </div>
        </form>
    </AdminModalShell>
  );
}

function DeleteDepartmentModal({
  department,
  onClose,
  onDeleted,
}: {
  department: DepartmentItem;
  onClose: () => void;
  onDeleted: (deletedId: string, deletedName: string) => void;
}) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleConfirmDelete() {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);
    setErrorMessage(null);

    try {
      const response = await fetch(`/api/admin/departments/${department.id}`, {
        method: 'DELETE',
      });
      const payload = (await response.json().catch(() => null)) as {
        ok?: boolean;
        id?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.ok) {
        setErrorMessage(payload?.error ?? 'Gagal menghapus bagian');
        setIsDeleting(false);
        return;
      }

      onDeleted(department.id, department.name);
      onClose();
    } catch {
      setErrorMessage('Gagal terhubung ke server. Silakan coba lagi.');
      setIsDeleting(false);
    }
  }

  const hasReferences =
    department.userCount > 0 || department.dispositionCount > 0;

  return (
    <AdminModalShell
      titleId="delete-dept-modal-title"
      title="Hapus Bagian?"
      subtitle={department.name}
      icon={<Trash2 className="h-4.5 w-4.5" aria-hidden="true" />}
      iconBgClass="bg-rose-50 text-rose-600"
      closeLabel="Tutup dialog hapus bagian"
      isBusy={isDeleting}
      onClose={onClose}
    >
      <div className="space-y-3 px-5 py-4">
          <p className="text-xs leading-relaxed text-[#475569]">
            Apakah Anda yakin ingin menghapus{' '}
            <span className="font-bold text-[#0f172a]">{department.name}</span>{' '}
            (PIC: {department.picName})? Tindakan ini tidak dapat dibatalkan.
          </p>

          {hasReferences && (
            <div
              role="note"
              className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                aria-hidden="true"
              />
              <span>
                Bagian ini masih terkait dengan{' '}
                <span className="font-bold">
                  {department.userCount} pengguna
                </span>{' '}
                dan{' '}
                <span className="font-bold">
                  {department.dispositionCount} disposisi
                </span>
                . Bagian yang sedang digunakan tidak dapat dihapus.
              </span>
            </div>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 rounded-b-2xl border-t border-[#e2e8f0] bg-[#f8fafc] px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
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
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            )}
            <span>{isDeleting ? 'Menghapus...' : 'Hapus Bagian'}</span>
          </button>
        </div>
    </AdminModalShell>
  );
}

export function UsersAndDepartmentsPanel({
  currentUserId,
  initialUsers,
  initialDepartments,
  onNotify,
  onDataChanged,
}: UsersAndDepartmentsPanelProps) {
  const [syncedProps, setSyncedProps] = useState({
    users: initialUsers,
    departments: initialDepartments,
  });
  const [usersList, setUsersList] = useState<UserItem[]>(initialUsers);
  const [departmentsList, setDepartmentsList] =
    useState<DepartmentItem[]>(initialDepartments);

  if (
    syncedProps.users !== initialUsers ||
    syncedProps.departments !== initialDepartments
  ) {
    setSyncedProps({ users: initialUsers, departments: initialDepartments });
    setUsersList(initialUsers);
    setDepartmentsList(initialDepartments);
  }

  const [userSearchQuery, setUserSearchQuery] = useState('');
  const [userModalState, setUserModalState] = useState<
    { open: false } | { open: true; mode: 'create' | 'edit'; user: UserItem | null }
  >({ open: false });

  const [deptModalState, setDeptModalState] = useState<
    | { open: false }
    | { open: true; mode: 'create' | 'edit'; department: DepartmentItem | null }
  >({ open: false });
  const [deleteDeptTarget, setDeleteDeptTarget] =
    useState<DepartmentItem | null>(null);

  const filteredUsers = useMemo(() => {
    const q = userSearchQuery.trim().toLowerCase();
    if (!q) {
      return usersList;
    }
    return usersList.filter((item) => {
      const roleLabel = getRoleMeta(item.role).label.toLowerCase();
      return (
        item.fullName.toLowerCase().includes(q) ||
        item.email.toLowerCase().includes(q) ||
        item.jobTitle.toLowerCase().includes(q) ||
        roleLabel.includes(q) ||
        (item.departmentName ?? '').toLowerCase().includes(q)
      );
    });
  }, [userSearchQuery, usersList]);

  async function refreshDepartmentsCounts() {
    try {
      const response = await fetch('/api/admin/departments', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) {
        return;
      }
      const payload = (await response.json().catch(() => null)) as {
        departments?: DepartmentItem[];
      } | null;
      if (payload?.departments) {
        setDepartmentsList(sortDepartmentsAlphabetically(payload.departments));
      }
    } catch {
      // Ignore transient refresh failure; user mutation already succeeded.
    }
  }

  function handleUserSaved(savedUser: UserItem, mode: 'create' | 'edit') {
    setUsersList((prev) => {
      const next =
        mode === 'create'
          ? [...prev, savedUser]
          : prev.map((item) => (item.id === savedUser.id ? savedUser : item));
      return sortUsersAlphabetically(next);
    });
    void refreshDepartmentsCounts();
    onDataChanged?.();
    onNotify({
      type: 'success',
      message:
        mode === 'create'
          ? `Pengguna ${savedUser.fullName} berhasil ditambahkan.`
          : `Data pengguna ${savedUser.fullName} berhasil diperbarui.`,
    });
  }

  function handleDepartmentSaved(
    savedDept: DepartmentItem,
    mode: 'create' | 'edit'
  ) {
    setDepartmentsList((prev) => {
      const next =
        mode === 'create'
          ? [...prev, savedDept]
          : prev.map((item) => (item.id === savedDept.id ? savedDept : item));
      return sortDepartmentsAlphabetically(next);
    });

    if (mode === 'edit') {
      setUsersList((prev) =>
        prev.map((user) =>
          user.departmentId === savedDept.id
            ? { ...user, departmentName: savedDept.name }
            : user
        )
      );
    }

    onDataChanged?.();
    onNotify({
      type: 'success',
      message:
        mode === 'create'
          ? `Bagian ${savedDept.name} berhasil ditambahkan.`
          : `Bagian ${savedDept.name} berhasil diperbarui.`,
    });
  }

  function handleDepartmentDeleted(deletedId: string, deletedName: string) {
    setDepartmentsList((prev) => prev.filter((item) => item.id !== deletedId));
    onDataChanged?.();
    onNotify({
      type: 'success',
      message: `Bagian ${deletedName} berhasil dihapus.`,
    });
  }

  return (
    <div className="space-y-6">
      {/* Daftar Pengguna */}
      <section
        aria-labelledby="users-table-heading"
        className="rounded-2xl border border-[#e2e8f0] bg-white shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Users className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="users-table-heading"
                  className="text-base font-bold text-[#0f172a]"
                >
                  Daftar Pengguna
                </h2>
                <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
                  {usersList.length.toLocaleString('id-ID')}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Kelola akun login, peran akses (RBAC), status aktif, dan kata
                sandi pengguna
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={userSearchQuery}
                onChange={(event) => setUserSearchQuery(event.target.value)}
                placeholder="Cari pengguna..."
                aria-label="Cari pengguna berdasarkan nama, email, jabatan, atau peran"
                className="w-full rounded-xl border border-[#e2e8f0] bg-[#f8fafc] py-2 pr-3 pl-8.5 text-xs text-[#0f172a] placeholder:text-[#94a3b8] focus:border-[#4f46e5] focus:bg-white focus:ring-2 focus:ring-[#4f46e5]/15 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                setUserModalState({ open: true, mode: 'create', user: null })
              }
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#4f46e5] px-4 py-2 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-[#4338ca]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah Pengguna</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          {filteredUsers.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-semibold text-[#475569]">
                {usersList.length === 0
                  ? 'Belum ada pengguna terdaftar'
                  : 'Tidak ada pengguna yang sesuai pencarian'}
              </p>
              {userSearchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => setUserSearchQuery('')}
                  className="mt-2 cursor-pointer text-xs font-semibold text-[#4f46e5] hover:underline"
                >
                  Reset pencarian
                </button>
              )}
            </div>
          ) : (
            <table className="min-w-full divide-y divide-[#e2e8f0] text-left">
              <thead>
                <tr className="bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3">
                    Nama &amp; Jabatan
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Email
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Peran
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Bagian
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e8f0] bg-white text-xs">
                {filteredUsers.map((user) => {
                  const roleMeta = getRoleMeta(user.role);
                  const isSelf = user.id === currentUserId;
                  return (
                    <tr
                      key={user.id}
                      className="transition-colors hover:bg-[#f8fafc]"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-[#0f172a]">
                            {user.fullName}
                          </span>
                          {isSelf && (
                            <span className="rounded-full border border-[#c7d2fe] bg-[#eef2ff] px-2 py-0.5 text-[10px] font-semibold text-[#4338ca]">
                              Anda
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#64748b]">
                          {user.jobTitle}
                        </p>
                      </td>

                      <td className="px-4 py-3.5 font-medium text-[#475569]">
                        {user.email}
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${roleMeta.badgeClass}`}
                        >
                          {roleMeta.label}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-[#475569]">
                        {user.departmentName ?? (
                          <span className="text-[#94a3b8]">-</span>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            user.isActive
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-[#e2e8f0] bg-[#f1f5f9] text-[#64748b]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              user.isActive ? 'bg-emerald-500' : 'bg-[#94a3b8]'
                            }`}
                            aria-hidden="true"
                          />
                          {user.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            setUserModalState({
                              open: true,
                              mode: 'edit',
                              user,
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] hover:text-[#4338ca]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Daftar Bagian / Unit */}
      <section
        aria-labelledby="departments-table-heading"
        className="rounded-2xl border border-[#e2e8f0] bg-white shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#e2e8f0] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#eef2ff] text-[#4f46e5]">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2
                  id="departments-table-heading"
                  className="text-base font-bold text-[#0f172a]"
                >
                  Daftar Bagian / Unit
                </h2>
                <span className="rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#475569]">
                  {departmentsList.length.toLocaleString('id-ID')}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#64748b]">
                Master data unit/bagian beserta pejabat PIC untuk tujuan
                disposisi
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              setDeptModalState({
                open: true,
                mode: 'create',
                department: null,
              })
            }
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#c7d2fe] bg-[#eef2ff] px-4 py-2 text-xs font-semibold text-[#4338ca] transition-colors hover:bg-[#e0e7ff]"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Tambah Bagian</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          {departmentsList.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-semibold text-[#475569]">
                Belum ada Bagian / Unit terdaftar
              </p>
              <p className="mt-1 text-xs text-[#64748b]">
                Tambahkan bagian agar dapat dipilih pada akun peran Bagian dan
                pengiriman disposisi.
              </p>
            </div>
          ) : (
            <table className="min-w-full divide-y divide-[#e2e8f0] text-left">
              <thead>
                <tr className="bg-[#f8fafc] text-[11px] font-semibold tracking-wider text-[#64748b] uppercase">
                  <th scope="col" className="px-5 py-3">
                    Nama Bagian
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Pejabat PIC
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Pengguna
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Disposisi
                  </th>
                  <th scope="col" className="px-5 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e2e8f0] bg-white text-xs">
                {departmentsList.map((dept) => (
                  <tr
                    key={dept.id}
                    className="transition-colors hover:bg-[#f8fafc]"
                  >
                    <td className="px-5 py-3.5 font-bold text-[#0f172a]">
                      {dept.name}
                    </td>

                    <td className="px-4 py-3.5 font-medium text-[#475569]">
                      {dept.picName}
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="inline-flex min-w-[28px] items-center justify-center rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#0f172a] tabular-nums">
                        {dept.userCount.toLocaleString('id-ID')}
                      </span>
                    </td>

                    <td className="px-4 py-3.5">
                      <span className="inline-flex min-w-[28px] items-center justify-center rounded-full bg-[#f1f5f9] px-2 py-0.5 text-[11px] font-semibold text-[#0f172a] tabular-nums">
                        {dept.dispositionCount.toLocaleString('id-ID')}
                      </span>
                    </td>

                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setDeptModalState({
                              open: true,
                              mode: 'edit',
                              department: dept,
                            })
                          }
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#e2e8f0] bg-white px-3 py-1.5 text-xs font-semibold text-[#0f172a] transition-colors hover:border-[#c7d2fe] hover:bg-[#eef2ff] hover:text-[#4338ca]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteDeptTarget(dept)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Hapus</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {userModalState.open && (
        <UserFormModal
          key={`${userModalState.mode}-${userModalState.user?.id ?? 'new'}`}
          mode={userModalState.mode}
          user={userModalState.user}
          departments={departmentsList}
          onClose={() => setUserModalState({ open: false })}
          onSaved={handleUserSaved}
        />
      )}

      {deptModalState.open && (
        <DepartmentFormModal
          key={`${deptModalState.mode}-${deptModalState.department?.id ?? 'new'}`}
          mode={deptModalState.mode}
          department={deptModalState.department}
          onClose={() => setDeptModalState({ open: false })}
          onSaved={handleDepartmentSaved}
        />
      )}

      {deleteDeptTarget && (
        <DeleteDepartmentModal
          key={deleteDeptTarget.id}
          department={deleteDeptTarget}
          onClose={() => setDeleteDeptTarget(null)}
          onDeleted={handleDepartmentDeleted}
        />
      )}
    </div>
  );
}
