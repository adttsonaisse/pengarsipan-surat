import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { db } from '@/db';
import { users } from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import {
  createSession,
  getSessionCookieOptions,
  SESSION_COOKIE_NAME,
  type SessionUser,
} from '@/lib/auth/session';

const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Email wajib diisi')
    .email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi'),
});

// Constant-time fallback hash used when account is absent/inactive to limit timing side-channels.
const DUMMY_PASSWORD_HASH =
  '$2b$10$O5hIZJOCHQwdvEEdHJ.U..uSBj0KtVm26KHia2KVNIzVviJHKEym6';

export async function POST(request: NextRequest) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Payload JSON tidak valid' },
      { status: 400 }
    );
  }

  const parsed = loginSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: parsed.error.issues[0]?.message ?? 'Data login tidak valid',
      },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  const hashToCompare = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
  const passwordValid = await bcrypt.compare(
    parsed.data.password,
    hashToCompare
  );

  if (!user || !user.isActive || !passwordValid) {
    return NextResponse.json(
      { error: 'Email atau kata sandi salah' },
      { status: 401 }
    );
  }

  const { token, expiresAt } = await createSession(user.id);

  await recordAuditLog({
    actorUserId: user.id,
    action: 'AUTH_LOGIN',
    entityType: 'user',
    entityId: user.id,
    metadata: {
      email: user.email,
      role: user.role,
    },
  });

  const sessionUser: SessionUser = {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    jobTitle: user.jobTitle,
    role: user.role,
    departmentId: user.departmentId,
  };

  const response = NextResponse.json({ user: sessionUser }, { status: 200 });
  response.cookies.set(
    SESSION_COOKIE_NAME,
    token,
    getSessionCookieOptions(expiresAt)
  );

  return response;
}
