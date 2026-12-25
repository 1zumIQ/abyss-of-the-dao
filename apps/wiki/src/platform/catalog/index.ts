import 'server-only';

import type { WikiEntrySearchScope } from '@daoyuan/content/search/keys';

import type { VersionKey } from '@daoyuan/content/versioning';
import { createCatalogReader } from '@/shared/catalog/reader';
import type { CatalogSearchResourceLocator, SearchResourceLocator } from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import {
  createDatasetCatalogSource,
  createWikiDatasetReader,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import type { CatalogSource } from '@daoyuan/data/server/catalog';
import { parseWikiProviderAssetOriginConfig } from '#wiki/provider/assets';
import { createWikiDatasetReadStore } from '#wiki/provider/wiki-datasets';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  createCurrentDatasetSearchAssets,
  createDatasetSearchResourceLocator,
  createWorkshopSearchResourceLocator,
  loadCatalogWorkshopSearchSession,
  loadDatasetSearchSession,
} from './dataset-search';
import { createPublishedVersions, type PublishedVersions } from './published-versions';
import { catalogRequestLoads, catalogRequestSlot } from './request-scope';
import { createWorkshopDatasets, type WorkshopDatasets } from './workshop-datasets';

export { notFoundOutsideRouteDomain } from './response-cache';
export type { WorkshopCitedEntry, WorkshopEntry } from './workshop-datasets';

/** The published Datasets, read with one pinned catalog per request. */
const reader: WikiDatasetReader = createWikiDatasetReader({
  store: createWikiDatasetReadStore({ requestState: catalogRequestSlot }),
  request: catalogRequestLoads,
});

/** The published Dataset reader. */
export function requireWikiDatasetReader(): WikiDatasetReader {
  return reader;
}

/** The "registered and published" version rule over the request's catalog. */
export const wikiPublishedVersions: PublishedVersions = createPublishedVersions(reader);

/** The versions the Wiki lists, oldest first. */
export const loadPublishedVersionKeys = wikiPublishedVersions.list;

/**
 * The version of a version route, checked above every Suspense boundary of
 * its layout or handler; a 404 for a version that is not registered and
 * published.
 */
export const requirePublishedVersion = wikiPublishedVersions.require;
export const publishedVersionOfStaticRoute = wikiPublishedVersions.ofStaticRoute;

/** Workshop content of the request's catalog. */
export const wikiWorkshopDatasets: WorkshopDatasets = createWorkshopDatasets(reader);

/** The catalog this deployment renders. */
export const wikiCatalogSource: CatalogSource = createDatasetCatalogSource(reader);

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
export const wikiCatalogSearchAssets: CatalogSearchAssets = createCurrentDatasetSearchAssets(reader);

/** Search resources by URL token, the version's Dataset manifest revision. */
export const wikiCatalogSearchResources: CatalogSearchResourceLocator = createDatasetSearchResourceLocator(reader);

/** The search session a page of this version hands the browser. */
export function loadCatalogSearchSession(version: VersionKey): Promise<CatalogSearchSession> {
  return runPromise(portStep(() => loadDatasetSearchSession(reader, version)));
}

/** Workshop search resources by URL token, the search manifest revision. */
export const wikiWorkshopSearchResources: SearchResourceLocator = createWorkshopSearchResourceLocator(reader);

/**
 * The search session a Workshop list hands the browser; null when the
 * request's catalog publishes no Workshop search.
 */
export function loadWorkshopListSearchSession(scope: WikiEntrySearchScope): Promise<CatalogSearchSession | null> {
  return runPromise(portStep(() => loadCatalogWorkshopSearchSession(reader, scope)));
}
