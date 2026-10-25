import 'server-only';

import {
  type VersionKey,
} from '@daoyuan/content/versioning';
import {
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
  type ResolvedModalCharacterAssetData,
} from '@daoyuan/catalog-data/server/modal-assets';
import { requireWikiCatalogVersion } from '@daoyuan/catalog-data/server/version';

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
