import 'server-only';

import type { WikiEntrySearchScope } from '@daoyuan/content/search';

import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import {
  createRevisionSearchResourceLocator,
  type CatalogSearchResourceLocator,
  type SearchResourceLocator,
} from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { createDatasetCatalogSource, type WikiDatasetReader } from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { generatedCatalogSource } from '@daoyuan/data/server';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import {
  loadCatalogSearchArtifact,
  loadCatalogSearchManifest,
} from '#wiki/provider/catalog-search';

import {
  createCurrentDatasetSearchAssets,
  createDatasetSearchResourceLocator,
  createWorkshopSearchResourceLocator,
  loadCatalogWorkshopSearchSession,
  loadDatasetSearchSession,
} from './dataset-search';

/**
 * Where a deployment reads its catalog. One backend per dataset source,
 * selected once; retiring deployment assets deletes its builder.
 */
export type WikiCatalogBackend = Readonly<{
  /** The published Dataset reader; null on deployment assets. */
  datasetReader: WikiDatasetReader | null;
  catalogSource: CatalogSource;
  searchAssets: CatalogSearchAssets;
  searchResources: CatalogSearchResourceLocator;
  loadSearchSession(version: VersionKey): Promise<CatalogSearchSession>;
  workshopSearchResources: SearchResourceLocator;
  loadWorkshopListSearchSession(scope: WikiEntrySearchScope): Promise<CatalogSearchSession | null>;
}>;

/**
 * The catalog bundled with the deployment: compiled search revisions name its
 * search resources, and it publishes no Workshop content.
 */
export function deploymentAssetsCatalogBackend(): WikiCatalogBackend {
  const searchAssets: CatalogSearchAssets = Object.freeze({
    loadSearchRevision: async (version: ConcreteVersionKey) => catalogSearchRevisions[version],
    loadManifest: loadCatalogSearchManifest,
    loadArtifact: loadCatalogSearchArtifact,
  });
  return {
    datasetReader: null,
    catalogSource: generatedCatalogSource,
    searchAssets,
    searchResources: createRevisionSearchResourceLocator(searchAssets),
    loadSearchSession: async (version) => {
      const searchRevision = catalogSearchRevisions[version];
      return { sourceVersion: version, searchRevision, token: searchRevision.slice('sha256:'.length) };
    },
    workshopSearchResources: async () => 404,
    loadWorkshopListSearchSession: async () => null,
  };
}

/** The published Datasets, read through one reader: search resources by Dataset manifest revision. */
export function publishedDatasetsCatalogBackend(reader: WikiDatasetReader): WikiCatalogBackend {
  return {
    datasetReader: reader,
    catalogSource: createDatasetCatalogSource(reader),
    searchAssets: createCurrentDatasetSearchAssets(reader),
    searchResources: createDatasetSearchResourceLocator(reader),
    loadSearchSession: (version) => loadDatasetSearchSession(reader, version),
    workshopSearchResources: createWorkshopSearchResourceLocator(reader),
    loadWorkshopListSearchSession: (scope) => loadCatalogWorkshopSearchSession(reader, scope),
  };
}
