import { timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { google } from 'googleapis';
import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { db } from '@/db';
import { systemSettings } from '@/db/schema';
import { recordAuditLog } from '@/lib/audit';
import { requireApiSession } from '@/lib/auth/rbac';
import { encryptSecret } from '@/lib/crypto';
import {
  createGoogleOAuth2Client,
  GDRIVE_OAUTH_STATE_COOKIE_NAME,
  getClearOAuthStateCookieOptions,
  getGoogleOAuthConfig,
} from '@/lib/storage/gdrive-oauth';

const DEFAULT_SETTINGS_ID = 'default';

function isValidOAuthState(
  queryState: string | null,
  cookieState: string | undefined
): boolean {
  if (!queryState || !cookieState) {
    return false;
  }
  const queryBuf = Buffer.from(queryState, 'utf8');
  const cookieBuf = Buffer.from(cookieState, 'utf8');
  if (queryBuf.length !== cookieBuf.length) {
    return false;
  }
  return timingSafeEqual(queryBuf, cookieBuf);
}

async function readStateCookie(request: NextRequest): Promise<string | undefined> {
  const fromRequest = request.cookies.get(GDRIVE_OAUTH_STATE_COOKIE_NAME)?.value;
  if (fromRequest !== undefined) {
    return fromRequest;
  }
  try {
    const cookieStore = await cookies();
    return cookieStore.get(GDRIVE_OAUTH_STATE_COOKIE_NAME)?.value;
  } catch {
    return undefined;
  }
}

function clearStateCookie(response: NextResponse): NextResponse {
  response.cookies.set(
    GDRIVE_OAUTH_STATE_COOKIE_NAME,
    '',
    getClearOAuthStateCookieOptions()
  );
  return response;
}

export async function GET(request: NextRequest) {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    return clearStateCookie(
      NextResponse.json(
        { error: 'Konfigurasi Google Drive OAuth belum lengkap' },
        { status: 503 }
      )
    );
  }

  const searchParams = request.nextUrl.searchParams;
  const queryState = searchParams.get('state');
  const cookieState = await readStateCookie(request);

  if (!isValidOAuthState(queryState, cookieState)) {
    return clearStateCookie(
      NextResponse.json(
        { error: 'State OAuth tidak valid atau telah kedaluwarsa' },
        { status: 400 }
      )
    );
  }

  const appBaseUrl = process.env.APP_URL?.trim() || request.url;
  const oauthError = searchParams.get('error');
  if (oauthError) {
    return clearStateCookie(
      NextResponse.redirect(new URL('/pengaturan?gdrive=error', appBaseUrl))
    );
  }

  const code = searchParams.get('code')?.trim();
  if (!code) {
    return clearStateCookie(
      NextResponse.json(
        { error: 'Kode otorisasi OAuth tidak ditemukan' },
        { status: 400 }
      )
    );
  }

  try {
    const oauth2Client = createGoogleOAuth2Client(config);
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const [existing] = await db
      .select({ gdriveRefreshTokenEnc: systemSettings.gdriveRefreshTokenEnc })
      .from(systemSettings)
      .where(eq(systemSettings.id, DEFAULT_SETTINGS_ID))
      .limit(1);

    const refreshTokenEnc = tokens.refresh_token
      ? encryptSecret(tokens.refresh_token)
      : existing?.gdriveRefreshTokenEnc ?? null;

    if (!refreshTokenEnc) {
      return clearStateCookie(
        NextResponse.json(
          {
            error:
              'Refresh token Google Drive tidak diterima. Silakan ulangi koneksi.',
          },
          { status: 400 }
        )
      );
    }

    const accessTokenEnc = tokens.access_token
      ? encryptSecret(tokens.access_token)
      : null;
    const tokenExpiresAt =
      typeof tokens.expiry_date === 'number'
        ? new Date(tokens.expiry_date)
        : null;

    const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
    const userInfo = await oauth2.userinfo.get();
    const accountEmail = userInfo.data.email ?? null;
    const now = new Date();

    await db
      .insert(systemSettings)
      .values({
        id: DEFAULT_SETTINGS_ID,
        gdriveConnected: true,
        gdriveAccountEmail: accountEmail,
        gdriveRefreshTokenEnc: refreshTokenEnc,
        gdriveAccessTokenEnc: accessTokenEnc,
        gdriveTokenExpiresAt: tokenExpiresAt,
        gdriveLastSyncedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: systemSettings.id,
        set: {
          gdriveConnected: true,
          gdriveAccountEmail: accountEmail,
          gdriveRefreshTokenEnc: refreshTokenEnc,
          gdriveAccessTokenEnc: accessTokenEnc,
          gdriveTokenExpiresAt: tokenExpiresAt,
          gdriveLastSyncedAt: now,
          updatedAt: now,
        },
      });

    await recordAuditLog({
      actorUserId: auth.user.id,
      action: 'GDRIVE_CONNECTED',
      entityType: 'system_settings',
      entityId: DEFAULT_SETTINGS_ID,
      metadata: { accountEmail },
    });

    return clearStateCookie(
      NextResponse.redirect(
        new URL('/pengaturan?gdrive=connected', appBaseUrl)
      )
    );
  } catch {
    return clearStateCookie(
      NextResponse.json(
        { error: 'Gagal menyelesaikan autentikasi Google Drive' },
        { status: 502 }
      )
    );
  }
}
