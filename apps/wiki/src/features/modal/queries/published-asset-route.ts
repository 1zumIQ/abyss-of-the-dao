import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';

import {
  getAllPublishedModalCharacterAssetParams,
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from '@/features/modal/assets/published';
import { requireWikiDatasetReader, wikiCatalogAssetOrigin } from '@/platform/catalog';

/** The published Datasets this deployment reads and the origin its Modal images use. */
export function publishedModalAssetContext(): PublishedModalAssetContext {
  return { reader: requireWikiDatasetReader(), assetOrigin: wikiCatalogAssetOrigin() };
}

export function resolvePublishedModalCharacterAssetRoute(version: VersionKey, rawName: string) {
  return resolvePublishedModalCharacterAsset(publishedModalAssetContext(), version, rawName);
}

export function getAllPublishedModalCharacterAssetRouteParams() {
  return getAllPublishedModalCharacterAssetParams(publishedModalAssetContext());
}
