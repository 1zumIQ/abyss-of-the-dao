import 'server-only';

import {
  WORKSHOP_API_NO_STORE_HEADERS,
} from '@/app/workshop/api/_lib/http';
import {
  revalidateWorkshopConsumerCache,
} from '@/modules/registry/server/consumer-cache';

import {
  authorizeWorkshopMaintenanceRequest,
} from '../../_lib/transport';

export type WorkshopConsumerCacheRefreshHandlerDependencies = Readonly<{
  environment: Readonly<Record<string, string | undefined>>;
  refreshConsumerPages: () => void | Promise<void>;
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

    await dependencies.refreshConsumerPages();
    return emptyResponse(204);
  };
}

export const workshopConsumerCacheRefreshHandler = (
  createWorkshopConsumerCacheRefreshHandler({
    environment: process.env,
    refreshConsumerPages: revalidateWorkshopConsumerCache,
  })
);
