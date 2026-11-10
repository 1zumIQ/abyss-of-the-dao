import 'server-only';

import { createCatalogReader } from '@/shared/catalog/reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { generatedCatalogSource } from '@daoyuan/data/server';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';

/** The catalog this deployment renders. */
export const wikiCatalogSource: CatalogSource = generatedCatalogSource;

/** Catalog reads with images projected through this deployment's asset origin. */
export const wikiCatalog = createCatalogReader({
  source: wikiCatalogSource,
  assetOrigin: () => parseWikiProviderAssetOriginConfig(process.env).origin,
});

/** The selected provider's storage of published catalog search resources. */
export const wikiCatalogSearchAssets: CatalogSearchAssets = Object.freeze({
  loadManifest: loadCatalogSearchManifest,
  loadArtifact: loadCatalogSearchArtifact,
});
