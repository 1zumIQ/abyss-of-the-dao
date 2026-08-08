import 'server-only';

import {
  normalizeVersionKey,
  type VersionKey,
} from '@daoyuan/catalog/versioning';
import {
  getAllModalCharacterAssetRouteParams,
  resolveModalCharacterAssetData,
  type ResolvedModalCharacterAssetData,
} from '@/modules/catalog/client-data/server/modal-assets-manifest';

export type ModalCharacterAssetRouteData = ResolvedModalCharacterAssetData;

export async function getModalCharacterAssetRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterAssetRouteData | null> {
  const version = normalizeVersionKey(versionValue);
  if (!version) throw new Error('Invalid version');
  return resolveModalCharacterAssetData(version, rawName);
}

export function getAllModalCharacterAssetParams(): Array<{
  version: VersionKey;
  name: string;
}> {
  return getAllModalCharacterAssetRouteParams();
}
