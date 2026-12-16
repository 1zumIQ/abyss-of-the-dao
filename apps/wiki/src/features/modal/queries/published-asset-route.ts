import 'server-only';

import type { VersionKey } from '@daoyuan/content/versioning';

import {
  resolvePublishedModalCharacterAsset,
  type PublishedModalAssetContext,
} from '@/features/modal/assets/published';
import { requireWikiDatasetReader, wikiCatalogAssetOrigin } from '@/platform/catalog';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

/** The published Datasets this deployment reads and the origin its Modal images use. */
export function publishedModalAssetContext(): PublishedModalAssetContext {
  return { reader: requireWikiDatasetReader(), assetOrigin: wikiCatalogAssetOrigin() };
}

/**
 * A character route of the request's catalog. Its asset references depend on
 * builtin Datasets alone, so the page that renders them needs no tag beyond
 * its own path: only a builtin change alters them, and that refreshes every page.
 */
export function resolvePublishedModalCharacterAssetRoute(version: VersionKey, rawName: string) {
  return runPromise(portStep(() => resolvePublishedModalCharacterAsset(publishedModalAssetContext(), version, rawName)));
}
