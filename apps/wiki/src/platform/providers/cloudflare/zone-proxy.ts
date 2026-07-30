import 'server-only';

import type { NextRequest } from 'next/server';

export function handleWikiProviderZoneRequest(
  _request: NextRequest,
): Response {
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
