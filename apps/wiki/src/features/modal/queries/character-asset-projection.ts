import 'server-only';

import type { ModalCharacterAssetRouteResolution } from '@/features/modal/assets/contracts';
import { requireWikiCatalogVersion } from '@/shared/catalog/version';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { resolvePublishedModalCharacterAssetRoute } from './published-asset-route';

export type ModalCharacterAssetRouteData = ModalCharacterAssetRouteResolution;

/** A character route resolved against the request's pinned catalog. */
export function getModalCharacterAssetRouteData(
  versionValue: unknown,
  rawName: string,
): Promise<ModalCharacterAssetRouteData | null> {
  return runPromise(portStep(() => resolvePublishedModalCharacterAssetRoute(requireWikiCatalogVersion(versionValue), rawName)));
}
