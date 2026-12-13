import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';
import { addCollectedRequestTags } from 'vinext/shims/fetch-cache';

import {
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from '@/features/modal/assets/published';
import { requireWikiDatasetReader, wikiCatalogAssetOrigin } from '@/platform/catalog';
import { WIKI_CATALOG_PIN_CACHE_TAG } from '@/platform/catalog/page-refresh-target';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The published Datasets this deployment reads and the origin its Modal images use. */
export function publishedModalAssetContext(): PublishedModalAssetContext {
  return { reader: requireWikiDatasetReader(), assetOrigin: wikiCatalogAssetOrigin() };
}

export function resolvePublishedModalCharacterAssetRoute(version: VersionKey, rawName: string) {
  return runPromise(Effect.gen(function* () {
    const asset = yield* portStep(() => resolvePublishedModalCharacterAsset(publishedModalAssetContext(), version, rawName));
    if (asset?.kind === 'found') addCollectedRequestTags([WIKI_CATALOG_PIN_CACHE_TAG]);
    return asset;
  }));
}
