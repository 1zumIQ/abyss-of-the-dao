import 'server-only';

import {
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
  type ResolvedModalCharacterAssetData,
} from '@/modules/catalog/client-data/server/modal-assets-manifest';
import { requireWikiCatalogVersion } from '@/modules/catalog/version/server';

export type ModalCharacterAssetRouteData = ResolvedModalCharacterAssetData;

export async function getModalCharacterAssetRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterAssetRouteData | null> {
  const version = requireWikiCatalogVersion(versionValue);
  return resolveModalCharacterAssetData(version, rawName);
}

export function getAllModalCharacterAssetParams(): Array<{
  version: VersionKey;
  name: string;
}> {
  return getAllModalCharacterAssetRouteParams();
}
