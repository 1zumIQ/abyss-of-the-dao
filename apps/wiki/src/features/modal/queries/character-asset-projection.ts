import 'server-only';

import {
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
  type ResolvedModalCharacterAssetData,
} from '@/features/modal/assets/manifest';
import { parseWikiDatasetSourceConfig } from '@/platform/datasets/config';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';

export type ModalCharacterAssetRouteData = ResolvedModalCharacterAssetData;

/**
 * On published Datasets the route resolves against the request's pinned
 * catalog. The module is loaded only then, so the deployment-asset route
 * keeps its narrow graph: no catalog reads and no projection hashing.
 */
function readsPublishedDatasets(): boolean {
  return parseWikiDatasetSourceConfig(process.env).source === 'kv';
}

export async function getModalCharacterAssetRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterAssetRouteData | null> {
  const version = requireWikiCatalogVersion(versionValue);
  if (readsPublishedDatasets()) {
    const { resolvePublishedModalCharacterAssetRoute } = await import('./published-asset-route');
    return resolvePublishedModalCharacterAssetRoute(version, rawName);
  }
  return resolveModalCharacterAssetData(version, rawName);
}

export async function getAllModalCharacterAssetParams(): Promise<Array<{
  version: VersionKey;
  name: string;
}>> {
  if (readsPublishedDatasets()) {
    const { getAllPublishedModalCharacterAssetRouteParams } = await import('./published-asset-route');
    return getAllPublishedModalCharacterAssetRouteParams();
  }
  return getAllModalCharacterAssetRouteParams();
}
