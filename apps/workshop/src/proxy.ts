import { createWorkshopAccessProxy } from '@/modules/access/server';

export const proxy = createWorkshopAccessProxy();

export const config = {
  // Public read handlers own their zone/error policy. Unknown API routes stay gated.
  // Keep literal, bounded groups: Next statically reads these and vinext validates
  // their regex safety. src/proxy.test.ts checks both engines and classification.
  matcher: [
    '/workshop',
    '/workshop/((?!api/registry(?:/|$)).*)',
    '/workshop/api/registry',
    '/workshop/api/registry/((?!packages(?:/|$)|publishers(?:/|$)|downloads(?:/|$)|targets/?$).*)',
    '/workshop/api/registry/downloads',
    '/workshop/api/registry/downloads/((?!rankings/?$|counts/?$).*)',
    '/workshop/api/registry/publishers',
    '/workshop/api/registry/publishers/:publisherId/((?!packages/?$).*)',
    '/workshop/api/registry/packages/:packageId/((?!downloads/?$|releases(?:/|$)).*)',
    '/workshop/api/registry/packages/:packageId/releases/:version/((?!readme(?:/raw)?/?$|entries/?$|assets/?$|relations/?$).*)',
    '/.well-known/workflow/:path*',
  ],
};
