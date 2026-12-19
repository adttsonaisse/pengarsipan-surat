import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { requireApiSession } from '@/lib/auth/rbac';
import {
  createGoogleOAuth2Client,
  GDRIVE_OAUTH_SCOPES,
  GDRIVE_OAUTH_STATE_COOKIE_NAME,
  getGoogleOAuthConfig,
  getOAuthStateCookieOptions,
} from '@/lib/storage/gdrive-oauth';

export async function GET() {
  const auth = await requireApiSession(['ADMIN']);
  if ('response' in auth) {
    return auth.response;
  }

  const config = getGoogleOAuthConfig();
  if (!config) {
    return NextResponse.json(
      { error: 'Konfigurasi Google Drive OAuth belum lengkap' },
      { status: 503 }
    );
  }

  const state = randomBytes(32).toString('hex');
  const oauth2Client = createGoogleOAuth2Client(config);
  const consentUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: [...GDRIVE_OAUTH_SCOPES],
    state,
  });

  const response = NextResponse.redirect(consentUrl);
  response.cookies.set(
    GDRIVE_OAUTH_STATE_COOKIE_NAME,
    state,
    getOAuthStateCookieOptions()
  );

  return response;
}
