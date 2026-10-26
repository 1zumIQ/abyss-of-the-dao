import 'server-only';

import { evaluateBrowserWriteAttestation } from '@/platform/http/server';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import { createWikiProviderCacheHeaders } from '#wiki/provider/cache-headers';
import { createApplauseHandlers, type ApplauseHandlerDependencies } from '@daoyuan/applause/server/http';
import { applauseCatalogRuntime } from './catalog-runtime';
import { getApplauseRuntimeServices } from './runtime';

/** Applause HTTP handlers bound to Wiki's runtime, failure log, trusted origins and CDN. */
export function createWikiApplauseHandlers(overrides: Partial<ApplauseHandlerDependencies> = {}) {
  return createApplauseHandlers({
    getRuntimeServices: () => getApplauseRuntimeServices(applauseCatalogRuntime),
    logFailure: logWikiServerFailure,
    isAttestedBrowserWrite: (request) => evaluateBrowserWriteAttestation(request, {
      additionalAllowedOrigins: process.env.APPLAUSE_ALLOWED_ORIGINS?.split(','),
    }).ok,
    cdnCacheHeaders: createWikiProviderCacheHeaders,
    ...overrides,
  });
}
