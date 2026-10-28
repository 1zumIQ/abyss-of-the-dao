import 'server-only';

import { workshopBrowserJsonResponse } from '@daoyuan/workshop-client/server/browser-json';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { decodeWorkshopPreviewRouteParams, workshopEntryPreviewApiPath, type WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';
import { authorizeConsumerPreview, type ConsumerPreviewAuthorizer } from './consumer-preview-access';
import { loadWorkshopModalEntry } from './materialized-runtime';
import { readWorkshopRuntimeEnvironment } from '@daoyuan/schema/workshop-runtime-environment';
import { publicRegistryReadHeaders } from './public-cache-policy';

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
      const publishedPublicRead = readWorkshopRuntimeEnvironment(environment) === 'production';
      const access = publishedPublicRead ? { kind: 'allowed' as const } : await (dependencies.authorize ?? authorizeConsumerPreview)(request, {
        method: request.method, canonicalPath,
      }, environment);
      if (access.kind !== 'allowed') {
        const response = empty(access.kind === 'unauthenticated' ? 401 : access.kind === 'denied' ? 403 : access.kind === 'limited' ? 429 : 503);
        if (access.kind === 'limited') response.headers.set('Retry-After', String(access.retryAfterSeconds));
        return response;
      }
      const entry = await (dependencies.loadEntry ?? loadWorkshopModalEntry)(identity);
      if (!entry) return empty(404);
      // Only current, available public Registry/ReleaseDocument bytes reach this
      // projection. Draft/review content and artifact download grants are separate.
      const responseHeaders = publishedPublicRead ? publicRegistryReadHeaders(environment, [
        { kind: 'package', packageId: identity.packageId },
        { kind: 'release-availability', packageId: identity.packageId, version: identity.version },
      ]) : headers();
      return request.method === 'HEAD'
        ? new Response(null, { headers: responseHeaders })
        : workshopBrowserJsonResponse(workshopModalAssetCodecV4.persistedSchema, entry.asset, { headers: responseHeaders });
    } catch {
      return empty(503);
    }
  };
}

export const readWorkshopEntryPreviewHttp = createWorkshopEntryPreviewHttpHandler();
