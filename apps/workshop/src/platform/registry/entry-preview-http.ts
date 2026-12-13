import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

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
  return (request: Request, params: WorkshopModalEntryRouteParams): Promise<Response> => runPromise(Effect.gen(function* () {
    const environment = dependencies.environment ?? process.env;
    const empty = (status: number) => new Response(null, { status, headers: headers() });
    if (environment.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') return empty(404);
    const { method } = request;
    if (method !== 'GET' && method !== 'HEAD') return empty(405);
    const identity = decodeWorkshopPreviewRouteParams(params);
    if (!identity) return empty(400);
    const canonicalPath = workshopEntryPreviewApiPath(identity);
    const url = new URL(request.url);
    if (url.pathname !== canonicalPath || url.search || url.hash) return empty(400);
    return yield* Effect.gen(function* () {
      const publishedPublicRead = readWorkshopRuntimeEnvironment(environment) === 'production';
      const access = publishedPublicRead ? { kind: 'allowed' as const } : yield* portStep(() => (dependencies.authorize ?? authorizeConsumerPreview)(request, {
        method, canonicalPath,
      }, environment));
      if (access.kind !== 'allowed') {
        const response = empty(access.kind === 'unauthenticated' ? 401 : access.kind === 'denied' ? 403 : access.kind === 'limited' ? 429 : 503);
        if (access.kind === 'limited') response.headers.set('Retry-After', String(access.retryAfterSeconds));
        return response;
      }
      const entry = yield* portStep(() => (dependencies.loadEntry ?? loadWorkshopModalEntry)(identity));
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
    }).pipe(
      // Any failure of the read, thrown or raised, answers 503.
      Effect.catchDefect(Effect.fail),
      Effect.catch(() => Effect.succeed(empty(503))),
    );
  }));
}

export const readWorkshopEntryPreviewHttp = createWorkshopEntryPreviewHttpHandler();
