import 'server-only';

import { WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';
import { WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS, workshopRegistryPublicCacheTag } from '@daoyuan/registry/domain/public-cache-policy';
import { createWorkshopProviderCacheHeaders } from '#workshop/provider/cache-headers';
import { resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

export function publicRegistryReadHeaders(environment: Readonly<Record<string, string | undefined>>) {
  return {
    ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ...createWorkshopProviderCacheHeaders(
      `public, s-maxage=${WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS}`,
      workshopRegistryPublicCacheTag(resolveWorkshopDeploymentEnvironment(environment)),
    ),
  };
}
