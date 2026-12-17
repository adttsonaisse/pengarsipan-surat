import { NextResponse } from 'next/server';
import type { UserRole } from '@/db/schema';
import { getSessionUser, type SessionUser } from './session';

export type Permission =
  | 'settings:manage'
  | 'upload:write'
  | 'letters:read'
  | 'letters:write'
  | 'letters:export'
  | 'documents:read'
  | 'documents:write'
  | 'categories:write'
  | 'dispositions:create'
  | 'dispositions:view_all'
  | 'dispositions:update_all'
  | 'dispositions:update_own';

const ROLE_PERMISSIONS: Record<UserRole, ReadonlySet<Permission>> = {
  ADMIN: new Set<Permission>([
    'settings:manage',
    'upload:write',
    'letters:read',
    'letters:write',
    'letters:export',
    'documents:read',
    'documents:write',
    'categories:write',
    'dispositions:create',
    'dispositions:view_all',
    'dispositions:update_all',
    'dispositions:update_own',
  ]),
  STAF_TU: new Set<Permission>([
    'upload:write',
    'letters:read',
    'letters:write',
    'letters:export',
    'documents:read',
    'documents:write',
    'categories:write',
    'dispositions:create',
    'dispositions:view_all',
    'dispositions:update_all',
    'dispositions:update_own',
  ]),
  PIMPINAN: new Set<Permission>([
    'letters:read',
    'letters:export',
    'documents:read',
    'dispositions:create',
    'dispositions:view_all',
    'dispositions:update_all',
    'dispositions:update_own',
  ]),
  BAGIAN: new Set<Permission>([
    'letters:read',
    'documents:read',
    'dispositions:update_own',
  ]),
};

/**
 * Checks whether a role grants the given capability permission.
 */
export function canAccess(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

/**
 * Guards an API route handler by verifying an active session and optional role allowlist.
 */
export async function requireApiSession(
  allowedRoles?: UserRole[]
): Promise<{ user: SessionUser } | { response: NextResponse }> {
  const user = await getSessionUser();
  if (!user) {
    return {
      response: NextResponse.json(
        { error: 'Sesi tidak valid atau telah berakhir' },
        { status: 401 }
      ),
    };
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(user.role)) {
    return {
      response: NextResponse.json(
        { error: 'Anda tidak memiliki akses ke fitur ini' },
        { status: 403 }
      ),
    };
  }

  return { user };
}
