import 'server-only';

import type { WikiEntrySearchScope } from '@daoyuan/content/search';

import type { VersionKey } from '@daoyuan/content/versioning';
import { createCatalogReader } from '@/shared/catalog/reader';
import type { CatalogSearchResourceLocator, SearchResourceLocator } from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { parseWikiDatasetSourceConfig, type WikiDatasetSource } from '@/platform/datasets/config';
import { createWikiDatasetReader, type WikiDatasetReader } from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';
import { createWikiDatasetReadStore } from '#wiki/provider/wiki-datasets';

import {
  deploymentAssetsCatalogBackend,
  publishedDatasetsCatalogBackend,
  type WikiCatalogBackend,
} from './catalog-backend';
import { createPublishedVersions, type PublishedVersions } from './published-versions';
import { catalogRequestLoads, catalogRequestSlot } from './request-scope';
import { createWorkshopDatasets, type WorkshopDatasets } from './workshop-datasets';

export { notFoundOutsideRouteDomain } from './response-cache';
export type { WorkshopCitedEntry, WorkshopEntry } from './workshop-datasets';

function requireDatasetSource(source: WikiDatasetSource | null): WikiDatasetSource {
  if (source === null) throw new Error('DAOYUAN_WIKI_DATASET_SOURCE must be unset, "assets" or "kv"');
  return source;
}

/** Where this deployment reads its catalog, chosen once by its source switch. */
export const wikiDatasetSource: WikiDatasetSource = requireDatasetSource(
  parseWikiDatasetSourceConfig(process.env).source,
);

/** The published Datasets, read with one pinned catalog per request, or deployment assets. */
const backend: WikiCatalogBackend = wikiDatasetSource === 'kv'
  ? publishedDatasetsCatalogBackend(createWikiDatasetReader({
    store: createWikiDatasetReadStore({ requestState: catalogRequestSlot }),
    request: catalogRequestLoads,
  }))
  : deploymentAssetsCatalogBackend();

/** The published Dataset reader; only a `kv` deployment has one. */
export function requireWikiDatasetReader(): WikiDatasetReader {
  const { datasetReader } = backend;
  if (datasetReader === null) throw new Error('This deployment reads its catalog from deployment assets');
  return datasetReader;
}

/** The "registered and published" version rule over the request's catalog. */
export const wikiPublishedVersions: PublishedVersions = createPublishedVersions(backend.datasetReader);

/** The versions the Wiki lists, oldest first. */
export const loadPublishedVersionKeys = wikiPublishedVersions.list;

/**
 * The version of a version route, checked above every Suspense boundary of
 * its layout or handler; a 404 for a version that is not registered and
 * published.
 */
export const requirePublishedVersion = wikiPublishedVersions.require;
export const publishedVersionOfStaticRoute = wikiPublishedVersions.ofStaticRoute;

/**
 * Workshop content of the request's catalog. A deployment that reads
 * deployment assets publishes none: its routes answer a 404 that is never
 * stored and sitemaps list nothing for it.
 */
export const wikiWorkshopDatasets: WorkshopDatasets = createWorkshopDatasets(backend.datasetReader);

/** The catalog this deployment renders. */
export const wikiCatalogSource: CatalogSource = backend.catalogSource;

/** The origin this deployment projects catalog images through. */
export function wikiCatalogAssetOrigin(): string | null {
  return parseWikiProviderAssetOriginConfig(process.env).origin;
}

/**
 * Catalog reads with images projected through this deployment's asset origin.
 * Each source read is shared inside the request's catalog scope, so the
 * metadata, layouts, page and static params of one render read it once.
 */
export const wikiCatalog = createCatalogReader({
  source: wikiCatalogSource,
  assetOrigin: wikiCatalogAssetOrigin,
  publishedVersions: loadPublishedVersionKeys,
  shareInRequest: catalogRequestLoads,
});

/** Search resources of the catalog the current request reads. */
export const wikiCatalogSearchAssets: CatalogSearchAssets = backend.searchAssets;

/**
 * Search resources by URL token: the compiled search revision on deployment
 * assets, the Dataset manifest revision on published Datasets.
 */
export const wikiCatalogSearchResources: CatalogSearchResourceLocator = backend.searchResources;

/** The search session a page of this version hands the browser. */
export async function loadCatalogSearchSession(version: VersionKey): Promise<CatalogSearchSession> {
  return backend.loadSearchSession(version);
}

/**
 * Workshop search resources by URL token, the search manifest revision. A
 * deployment that reads deployment assets publishes none.
 */
export const wikiWorkshopSearchResources: SearchResourceLocator = backend.workshopSearchResources;

/**
 * The search session a Workshop list hands the browser; null when the
 * request's catalog publishes no Workshop search, and on deployment assets.
 */
export async function loadWorkshopListSearchSession(scope: WikiEntrySearchScope): Promise<CatalogSearchSession | null> {
  return backend.loadWorkshopListSearchSession(scope);
}
