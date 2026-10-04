import 'server-only';

import { workshopBrowserJsonResponse } from '@/platform/browser-json';
import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { decodeWorkshopPreviewRouteParams, workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@/modules/registry/domain/preview-route';
import { authorizeConsumerPreview, type ConsumerPreviewAuthorizer } from './consumer-preview-access';
import { loadWorkshopModalEntry } from './modal-entry';

const headers = () => ({
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  ...createWorkshopProviderCacheHeaders('no-store'),
});

export function createWorkshopEntryPreviewHttpHandler(dependencies: Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  authorize?: ConsumerPreviewAuthorizer;
  loadEntry?: typeof loadWorkshopModalEntry;
}> = {}) {
  return async (request: Request, params: WorkshopModalEntryRouteParams): Promise<Response> => {
    const environment = dependencies.environment ?? process.env;
    const empty = (status: number) => new Response(null, { status, headers: headers() });
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') return empty(404);
    if (request.method !== 'GET' && request.method !== 'HEAD') return empty(405);
    const identity = decodeWorkshopPreviewRouteParams(params);
    if (!identity) return empty(400);
    const canonicalPath = workshopEntryPreviewApiPath(identity);
    const url = new URL(request.url);
    if (url.pathname !== canonicalPath || url.search || url.hash) return empty(400);
    try {
      const access = await (dependencies.authorize ?? authorizeConsumerPreview)(request, {
        method: request.method, canonicalPath,
      }, environment);
      if (access.kind !== 'allowed') {
        const response = empty(access.kind === 'unauthenticated' ? 401 : access.kind === 'denied' ? 403 : access.kind === 'limited' ? 429 : 503);
        if (access.kind === 'limited') response.headers.set('Retry-After', String(access.retryAfterSeconds));
        return response;
      }
      const entry = await (dependencies.loadEntry ?? loadWorkshopModalEntry)(identity);
      if (!entry) return empty(404);
      return request.method === 'HEAD'
        ? empty(200)
        : workshopBrowserJsonResponse(workshopModalAssetCodecV4.persistedSchema, entry.asset, { headers: headers() });
    } catch {
      return empty(503);
    }
  };
}

export const readWorkshopEntryPreviewHttp = createWorkshopEntryPreviewHttpHandler();
