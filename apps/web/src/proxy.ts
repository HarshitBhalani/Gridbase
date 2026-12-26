import { NextResponse, type NextRequest } from 'next/server';

/**
 * Forwards /api to the API server. The browser only talks to this origin, so login cookies stay
 * first-party.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const target = new URL(process.env.API_URL ?? 'http://localhost:4000');
  target.pathname = pathname;
  target.search = search;

  const headers = new Headers(request.headers);
  const secret = process.env.PROXY_SECRET;
  if (secret) {
    headers.set('x-proxy-secret', secret);
    // The last address was added by the host itself, so visitors cannot make it up.
    const address = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
    if (address) headers.set('x-client-ip', address);
    else headers.delete('x-client-ip');
  }
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = { matcher: '/api/:path*' };
