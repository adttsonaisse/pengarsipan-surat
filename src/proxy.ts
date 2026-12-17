import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/auth/constants';

/**
 * Next.js 16 Proxy enforcing cookie-presence routing between `/login` and protected pages.
 * Full session token & active-user validation still executes server-side via `getSessionUser()`.
 */
export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  const hasSessionCookie = Boolean(
    request.cookies.get(SESSION_COOKIE_NAME)?.value?.trim()
  );

  if (pathname === '/login') {
    if (hasSessionCookie && searchParams.get('reason') !== 'expired') {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return NextResponse.next();
  }

  if (!hasSessionCookie) {
    return NextResponse.redirect(new URL('/login', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    /*
     * Match all page routes including `/login`, excluding:
     * - api (API routes enforce their own 401/403 via requireApiSession)
     * - _next/static, _next/image (Next.js internal assets)
     * - favicon.ico, sitemap.xml, robots.txt, and static file extensions
     */
    '/((?!api(?:/|$)|_next/static|_next/image|favicon\\.ico|sitemap\\.xml|robots\\.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|woff|woff2)$).*)',
  ],
};
