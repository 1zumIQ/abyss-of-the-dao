import { createWorkshopAccessProxy } from '@/modules/access/server';

export const proxy = createWorkshopAccessProxy();

export const config = {
  // The public Registry pointer enforces the zone flag in its own handler.
  // Matching it here vetoes its explicit CDN policy in vinext's admission pass.
  matcher: [
    '/workshop/:path*',
    '/.well-known/workflow/:path*',
  ],
};
