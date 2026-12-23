import 'server-only';

import {
  decodeRegistryConsumerCacheRefreshHeader,
  REGISTRY_CONSUMER_CACHE_REFRESH_HEADER,
  type RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
} from '@/app/workshop/api/_lib/http';
import { respondWorkshopRoute } from '@/app/workshop/api/_lib/http-effect';
import {
  getWorkshopPublicationRegistryRuntime,
} from '@/platform/publication/registry-publication-runtime';
import {
  revalidateWorkshopConsumerCache,
} from '@/platform/registry/consumer-cache';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  authorizeWorkshopMaintenanceRequest,
} from '../../_lib/transport';

export type WorkshopConsumerCacheRefreshHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  refreshConsumerPages: (target?: RegistryConsumerCacheRefreshTarget) => void | Promise<void>;
}>;

function emptyResponse(status: number): Response {
  return new Response(null, {
    status,
    headers: WORKSHOP_API_NO_STORE_HEADERS,
  });
}

export function createWorkshopConsumerCacheRefreshHandler(
  dependencies: WorkshopConsumerCacheRefreshHandlerDependencies,
): (request: Request) => Promise<Response> {
  return function refreshWorkshopConsumerCache(request) {
    return respondWorkshopRoute('registry', Effect.gen(function* () {
      const authorization = authorizeWorkshopMaintenanceRequest(
        request,
        dependencies.environment,
      );
      if (!authorization.ok) return emptyResponse(authorization.status);

      const encoded = request.headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER);
      if (encoded === null) {
        yield* portStep(() => dependencies.refreshConsumerPages());
      } else {
        const target = decodeRegistryConsumerCacheRefreshHeader(encoded);
        if (target === null) return emptyResponse(400);
        yield* portStep(() => dependencies.refreshConsumerPages(target));
      }
      return emptyResponse(204);
    }), {
      request,
      subsystem: 'registry',
      operation: 'refresh_consumer_cache',
      // Any answer but 204 keeps the caller's refresh pending.
      project: () => emptyResponse(503),
    });
  };
}

export const workshopConsumerCacheRefreshHandler = (
  createWorkshopConsumerCacheRefreshHandler({
    environment: process.env,
    refreshConsumerPages: (target) => runPromise(Effect.gen(function* () {
      if (target === undefined) return yield* portStep(() => revalidateWorkshopConsumerCache());
      const plan = yield* portStep(() => getWorkshopPublicationRegistryRuntime()
        .cacheInvalidationService.resolveConsumerCacheInvalidation(target));
      yield* portStep(() => revalidateWorkshopConsumerCache(plan));
    })),
  })
);
