import 'server-only';

import { createCatalogReader } from '@daoyuan/catalog-data/server/catalog';
import type { CatalogSearchAssets } from '@daoyuan/catalog-data/server/search';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';

/** Catalog reads with images projected through this deployment's asset origin. */
export const wikiCatalog = createCatalogReader({
  assetOrigin: () => parseWikiProviderAssetOriginConfig(process.env).origin,
});

/** The selected provider's storage of published catalog search resources. */
export const wikiCatalogSearchAssets: CatalogSearchAssets = Object.freeze({
  loadManifest: loadCatalogSearchManifest,
  loadArtifact: loadCatalogSearchArtifact,
});
