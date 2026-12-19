import { google } from 'googleapis';

export const GDRIVE_OAUTH_STATE_COOKIE_NAME = 'earsip_gdrive_oauth_state';
export const GDRIVE_OAUTH_STATE_TTL_SECONDS = 10 * 60;

export const GDRIVE_OAUTH_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
  'https://www.googleapis.com/auth/userinfo.email',
] as const;

export type GoogleOAuthConfig = {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
};

/**
 * Reads and validates Google OAuth 2.0 client configuration from environment variables.
 */
export function getGoogleOAuthConfig(): GoogleOAuthConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() ?? '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() ?? '';

  if (!clientId || !clientSecret || !redirectUri) {
    return null;
  }

  return { clientId, clientSecret, redirectUri };
}

/**
 * Creates a configured Google OAuth2 client instance.
 */
export function createGoogleOAuth2Client(config: GoogleOAuthConfig) {
  return new google.auth.OAuth2(
    config.clientId,
    config.clientSecret,
    config.redirectUri
  );
}

/**
 * Returns HTTP-only cookie options for the temporary Google OAuth CSRF state cookie.
 */
export function getOAuthStateCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GDRIVE_OAUTH_STATE_TTL_SECONDS,
    expires: new Date(Date.now() + GDRIVE_OAUTH_STATE_TTL_SECONDS * 1000),
  };
}

/**
 * Returns cookie options that immediately clear the Google OAuth CSRF state cookie.
 */
export function getClearOAuthStateCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  };
}
