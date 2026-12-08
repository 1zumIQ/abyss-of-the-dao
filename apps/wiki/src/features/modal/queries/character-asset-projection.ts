import 'server-only';

import type { ModalCharacterAssetRouteResolution } from '@/features/modal/assets/contracts';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';

import { resolvePublishedModalCharacterAssetRoute } from './published-asset-route';

export type ModalCharacterAssetRouteData = ModalCharacterAssetRouteResolution;

/** A character route resolved against the request's pinned catalog. */
export async function getModalCharacterAssetRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterAssetRouteData | null> {
  return resolvePublishedModalCharacterAssetRoute(requireWikiCatalogVersion(versionValue), rawName);
}
