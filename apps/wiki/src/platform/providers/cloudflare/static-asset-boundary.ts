import 'server-only';

import { notFoundResponse } from './boundary-response';

const STATIC_ASSET_PREFIXES = [
  '/_next/static',
  '/_daoyuan',
] as const;

/**
 * Keep missing framework and Wiki-owned internal assets from reaching the
 * framework. A direct request under either namespace that reaches this
 * boundary is an asset miss or a private implementation path; the framework
 * would otherwise answer it with the HTML app shell at HTTP 200.
 */
export function rejectMissingStaticAssetRequest(request: Request): Response | null {
  const pathname = new URL(request.url).pathname;
  if (!STATIC_ASSET_PREFIXES.some((prefix) => (
    pathname === prefix || pathname.startsWith(`${prefix}/`)
  ))) {
    return null;
  }
  return notFoundResponse();
}
