import { NextResponse } from 'next/server';
import type { UserRole } from '@/db/schema';
import { canAccess, type Permission } from './permissions';
import { getSessionUser, type SessionUser } from './session';

export { canAccess, type Permission };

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
