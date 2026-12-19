import { and, eq, gt } from 'drizzle-orm';
import { io } from 'next/cache';
import { cookies } from 'next/headers';
import { unstable_rethrow } from 'next/navigation';
import { db } from '@/db';
import { sessions, users, type UserRole } from '@/db/schema';
import { generateSessionToken, hashToken } from '@/lib/crypto';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_DAYS,
  SESSION_TTL_SECONDS,
} from './constants';

export { SESSION_COOKIE_NAME, SESSION_TTL_DAYS, SESSION_TTL_SECONDS };

export type SessionUser = {
  id: string;
  fullName: string;
  email: string;
  jobTitle: string;
  role: UserRole;
  departmentId: string | null;
};

const MAX_TOKEN_LENGTH = 512;
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

function sanitizeRawToken(rawToken: string | null | undefined): string | null {
  if (typeof rawToken !== 'string') {
    return null;
  }
  const trimmed = rawToken.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_TOKEN_LENGTH ||
    CONTROL_CHAR_REGEX.test(trimmed)
  ) {
    return null;
  }
  return trimmed;
}

/**
 * Returns HTTP-only cookie attributes for active e-Arsip sessions.
 */
export function getSessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: expiresAt,
    maxAge: SESSION_TTL_SECONDS,
  };
}

/**
 * Returns cookie attributes that immediately expire the session cookie.
 */
export function getClearSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires: new Date(0),
    maxAge: 0,
  };
}

/**
 * Creates a persisted database session for the given user and returns the raw token.
 */
export async function createSession(
  userId: string
): Promise<{ token: string; expiresAt: Date }> {
  const token = generateSessionToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);

  await db.insert(sessions).values({
    userId,
    tokenHash,
    expiresAt,
  });

  return { token, expiresAt };
}

/**
 * Validates a raw session token against active sessions and active users.
 * Returns `null` gracefully for missing, malformed, expired, or inactive sessions.
 */
export async function getSessionUserFromToken(
  rawToken: string | null | undefined
): Promise<SessionUser | null> {
  const token = sanitizeRawToken(rawToken);
  if (!token) {
    return null;
  }

  try {
    const tokenHash = hashToken(token);
    const now = new Date();

    const [row] = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        jobTitle: users.jobTitle,
        role: users.role,
        departmentId: users.departmentId,
        isActive: users.isActive,
        expiresAt: sessions.expiresAt,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(
        and(
          eq(sessions.tokenHash, tokenHash),
          gt(sessions.expiresAt, now),
          eq(users.isActive, true)
        )
      )
      .limit(1);

    if (!row || !row.isActive || row.expiresAt <= now) {
      return null;
    }

    return {
      id: row.id,
      fullName: row.fullName,
      email: row.email,
      jobTitle: row.jobTitle,
      role: row.role,
      departmentId: row.departmentId,
    };
  } catch {
    return null;
  }
}

/**
 * Reads `earsip_session` from Next.js request cookies and resolves the active user.
 */
export async function getSessionUser(): Promise<SessionUser | null> {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    // Link prefetches (`partialPrefetching`) resolve cookies() while prerendering, so without
    // this the session lookup would run there and fail on its `new Date()` expiry check.
    await io();
    return await getSessionUserFromToken(rawToken);
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/**
 * Deletes the database session row matching `rawToken`, if well-formed.
 */
export async function destroySessionByToken(
  rawToken: string | null | undefined
): Promise<void> {
  const token = sanitizeRawToken(rawToken);
  if (!token) {
    return;
  }

  const tokenHash = hashToken(token);
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

/**
 * Revokes the current cookie session in the database and expires the cookie.
 */
export async function destroyCurrentSession(): Promise<void> {
  try {
    const cookieStore = await cookies();
    const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    await destroySessionByToken(rawToken);
    cookieStore.set(SESSION_COOKIE_NAME, '', getClearSessionCookieOptions());
  } catch (error) {
    unstable_rethrow(error);
  }
}
