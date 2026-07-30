import type { NextRequest } from 'next/server';
import {
  handleWikiProviderZoneRequest,
} from '#wiki/provider/zone-proxy';

export function proxy(request: NextRequest): Response | Promise<Response> {
  return handleWikiProviderZoneRequest(request);
}

export const config = {
  matcher: [
    '/workshop/:path*',
    '/workshop-static/:path*',
    '/scripts/:path*',
    '/scripts-static/:path*',
  ],
};
