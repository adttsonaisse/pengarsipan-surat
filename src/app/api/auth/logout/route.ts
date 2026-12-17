import { NextResponse, type NextRequest } from 'next/server';
import { recordAuditLog } from '@/lib/audit';
import {
  destroyCurrentSession,
  destroySessionByToken,
  getClearSessionCookieOptions,
  getSessionUser,
  getSessionUserFromToken,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from '@/lib/auth/session';

export async function POST(request: NextRequest) {
  const tokenFromRequest = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  let user: SessionUser | null = null;

  if (tokenFromRequest) {
    user = await getSessionUserFromToken(tokenFromRequest);
    await destroySessionByToken(tokenFromRequest);
  } else {
    user = await getSessionUser();
    await destroyCurrentSession();
  }

  if (user) {
    await recordAuditLog({
      actorUserId: user.id,
      action: 'AUTH_LOGOUT',
      entityType: 'user',
      entityId: user.id,
    });
  }

  const response = NextResponse.json({ ok: true }, { status: 200 });
  response.cookies.set(SESSION_COOKIE_NAME, '', getClearSessionCookieOptions());

  return response;
}
