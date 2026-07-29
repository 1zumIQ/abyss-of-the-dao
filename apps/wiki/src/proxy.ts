import type { NextRequest } from 'next/server';

export function proxy(_request: NextRequest): Response {
  return new Response('Not Found', {
    status: 404,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}

export const config = {
  matcher: [
    '/workshop/:path*',
    '/workshop-static/:path*',
    '/scripts/:path*',
    '/scripts-static/:path*',
  ],
};
