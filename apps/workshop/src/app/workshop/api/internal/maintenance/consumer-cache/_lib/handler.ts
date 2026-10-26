import 'server-only';

import {
  REGISTRY_CONSUMER_CACHE_REFRESH_HEADER,
  registryConsumerCacheRefreshCodec,
  type RegistryConsumerCacheRefreshTarget,
} from '@daoyuan/registry/domain/consumer-cache-invalidation';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
} from '@/app/workshop/api/_lib/http';
import {
  revalidateWorkshopConsumerCache,
} from '@/platform/registry/consumer-cache';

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
  return async function refreshWorkshopConsumerCache(request) {
    const authorization = authorizeWorkshopMaintenanceRequest(
      request,
      dependencies.environment,
    );
    if (!authorization.ok) return emptyResponse(authorization.status);

    const encoded = request.headers.get(REGISTRY_CONSUMER_CACHE_REFRESH_HEADER);
    if (encoded === null) {
      await dependencies.refreshConsumerPages();
    } else {
      if (encoded.length > 4096) return emptyResponse(400);
      const target = registryConsumerCacheRefreshCodec.safeDecodeJson(encoded);
      if (!target.success) return emptyResponse(400);
      await dependencies.refreshConsumerPages(target.data.data);
    }
    return emptyResponse(204);
  };
}

export const workshopConsumerCacheRefreshHandler = (
  createWorkshopConsumerCacheRefreshHandler({
    environment: process.env,
    refreshConsumerPages: async (target) => {
      if (target === undefined) return revalidateWorkshopConsumerCache();
      const { getWorkshopPublicationRegistryRuntime } = await import('@/platform/publication/registry-publication-runtime');
      const plan = await getWorkshopPublicationRegistryRuntime()
        .cacheInvalidationService.resolveConsumerCacheInvalidation(target);
      await revalidateWorkshopConsumerCache(plan);
    },
  })
);
