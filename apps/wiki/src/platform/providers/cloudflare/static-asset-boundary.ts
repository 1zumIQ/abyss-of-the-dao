import 'server-only';

import { notFoundResponse } from './boundary-response';

const NEXT_STATIC_ASSET_PREFIX = '/_next/static';

/**
 * Keep missing `/_next/static/*` requests from reaching the framework. With
 * assets-first routing (`run_worker_first` covers only Catalog search assets
 * and the character registry), any static request that reaches this worker is
 * by construction an asset miss — and the framework would otherwise answer it
 * with the HTML app shell at HTTP 200, which a browser's dynamic `import()`
 * rejects with a JavaScript MIME type error.
 */
export function rejectMissingStaticAssetRequest(request: Request): Response | null {
  const pathname = new URL(request.url).pathname;
  if (
    pathname !== NEXT_STATIC_ASSET_PREFIX
    && !pathname.startsWith(`${NEXT_STATIC_ASSET_PREFIX}/`)
  ) {
    return null;
  }
  return notFoundResponse();
}
