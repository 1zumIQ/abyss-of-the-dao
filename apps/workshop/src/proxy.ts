import { createWorkshopAccessProxy } from '@/modules/access/server';

export const proxy = createWorkshopAccessProxy();

export const config = {
  matcher: [
    '/workshop/:path*',
    '/workshop-static/registry/v1/current.json',
    '/.well-known/workflow/:path*',
  ],
};
