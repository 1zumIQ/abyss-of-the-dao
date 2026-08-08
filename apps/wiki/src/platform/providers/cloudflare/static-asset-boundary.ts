import 'server-only';

import { notFoundResponse } from './boundary-response';

const STATIC_ASSET_PREFIXES = [
  '/_next/static',
  '/_daoyuan/catalog-modal',
  '/_daoyuan/modal-descriptor',
] as const;

/**
 * Keep missing framework and Wiki-owned static assets from reaching the framework. With
 * assets-first routing (`run_worker_first` covers only Catalog search assets
 * and the character registry), any static request that reaches this worker is
 * by construction an asset miss — and the framework would otherwise answer it
 * with the HTML app shell at HTTP 200, which a browser's dynamic `import()`
 * rejects with a JavaScript MIME type error.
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
