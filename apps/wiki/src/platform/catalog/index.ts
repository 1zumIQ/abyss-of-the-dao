import 'server-only';

import { createCatalogReader } from '@/shared/catalog/reader';
import { parseWikiDatasetSourceConfig, type WikiDatasetSource } from '@/platform/datasets/config';
import { createDatasetCatalogSource, createWikiDatasetReader } from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { generatedCatalogSource } from '@daoyuan/data/server';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';
import { createWikiDatasetReadStore } from '#wiki/provider/wiki-datasets';

import { createCatalogRequestPin } from './request-pin';

function selectCatalogSource(source: WikiDatasetSource | null): CatalogSource {
  if (source === null) throw new Error('DAOYUAN_WIKI_DATASET_SOURCE must be unset, "assets" or "kv"');
  if (source === 'assets') return generatedCatalogSource;
  return createDatasetCatalogSource(createWikiDatasetReader({
    store: createWikiDatasetReadStore(),
    pin: createCatalogRequestPin(),
  }));
}

/** The catalog this deployment renders, chosen once by its source switch. */
export const wikiCatalogSource: CatalogSource = selectCatalogSource(
  parseWikiDatasetSourceConfig(process.env).source,
);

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
