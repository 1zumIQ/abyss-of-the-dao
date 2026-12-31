import 'server-only';

import { WORKSHOP_API_RESPONSE_SECURITY_HEADERS } from '@daoyuan/workshop-client/server/browser-json';
import { WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS, workshopRegistryPublicCacheTag, type RegistryPublicCacheScope } from '@daoyuan/registry/domain/public-cache-policy';
import type { WorkshopPreviewEntryIdentity } from '@daoyuan/registry/domain/preview-route';
import { createWorkshopProviderCacheHeaders, tagWorkshopPage } from '#workshop/provider/cache-headers';
import { readWorkshopRuntimeEnvironment, resolveWorkshopDeploymentEnvironment } from '@daoyuan/schema/workshop-runtime-environment';

/** Only Production admits anonymous reads of published entries and opening presets. */
export function isConsumerPreviewPublic(environment: Readonly<Record<string, string | undefined>> = process.env) {
  return readWorkshopRuntimeEnvironment(environment) === 'production';
}

export function releaseAvailabilityScopes({ packageId, version }: Pick<WorkshopPreviewEntryIdentity, 'packageId' | 'version'>): RegistryPublicCacheScope[] {
  return [{ kind: 'package', packageId }, { kind: 'release-availability', packageId, version }];
}

function publicRegistryReadTags(
  environment: Readonly<Record<string, string | undefined>>,
  scopes: readonly RegistryPublicCacheScope[],
) {
  const deployment = resolveWorkshopDeploymentEnvironment(environment);
  return [
    workshopRegistryPublicCacheTag(deployment),
    ...scopes.map(scope => workshopRegistryPublicCacheTag(deployment, scope)),
  ];
}

export function tagEntryPreviewPage(entry: WorkshopPreviewEntryIdentity, available: boolean) {
  const scopes = releaseAvailabilityScopes(entry);
  // A previously absent release can appear on publication. Existing versions
  // have immutable content and stay warm when a different version is published.
  if (!available) scopes.push({ kind: 'package-history', packageId: entry.packageId });
  tagWorkshopPage(publicRegistryReadTags(process.env, scopes));
}

export function publicRegistryReadHeaders(
  environment: Readonly<Record<string, string | undefined>>,
  scopes: readonly RegistryPublicCacheScope[],
) {
  return {
    ...WORKSHOP_API_RESPONSE_SECURITY_HEADERS,
    'Cache-Control': 'public, max-age=0, must-revalidate',
    ...createWorkshopProviderCacheHeaders(
      `public, s-maxage=${WORKSHOP_REGISTRY_PUBLIC_CACHE_SECONDS}`,
      publicRegistryReadTags(environment, scopes),
    ),
  };
}
