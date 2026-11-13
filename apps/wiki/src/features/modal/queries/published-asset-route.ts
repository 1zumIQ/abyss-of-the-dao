import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';
import { addCollectedRequestTags } from 'vinext/shims/fetch-cache';

import {
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from '@/features/modal/assets/published';
import { requireWikiDatasetReader, wikiCatalogAssetOrigin } from '@/platform/catalog';
import { WIKI_CATALOG_PIN_CACHE_TAG } from '@/platform/catalog/page-refresh-target';

/** The published Datasets this deployment reads and the origin its Modal images use. */
export function publishedModalAssetContext(): PublishedModalAssetContext {
  return { reader: requireWikiDatasetReader(), assetOrigin: wikiCatalogAssetOrigin() };
}

export async function resolvePublishedModalCharacterAssetRoute(version: VersionKey, rawName: string) {
  const asset = await resolvePublishedModalCharacterAsset(publishedModalAssetContext(), version, rawName);
  if (asset?.kind === 'found') addCollectedRequestTags([WIKI_CATALOG_PIN_CACHE_TAG]);
  return asset;
}
