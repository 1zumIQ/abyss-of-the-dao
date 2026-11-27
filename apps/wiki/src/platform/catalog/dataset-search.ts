import 'server-only';

import type { CatalogSearchScope, WikiEntrySearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import {
  WIKI_DATASET_RESOURCES,
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  wikiDatasetKeys,
  type WikiDatasetSearchKind,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/workshop-search';
import { BUILTIN_WIKI_DATASET_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiCatalog,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { searchShardPrefixes, type CatalogSearchManifest } from '@daoyuan/search/contracts';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
  type CatalogSearchResource,
} from '@daoyuan/search/resource';

import type {
  CatalogSearchResourceLocator,
  SearchResourceLocator,
  SearchResources,
} from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { catalogSearchPolicyOf, type CatalogSearchSource } from '@/shared/search/search-source';

import { catalogRequestLoads } from './request-scope';

const utf8 = new TextEncoder();

/**
 * One published search in the builtin formats: a builtin Dataset's, or the
 * catalog's Workshop search. `owner` is the pinned value that references it,
 * so a verified manifest is kept as long as that value.
 */
type PublishedSearch = Readonly<{
  owner: object;
  source: CatalogSearchSource;
  /** The key of the value that references the search, which an unusable resource reports. */
  key: string;
  description: string;
  /** The manifest's stored text; null when none is published. */
  manifest(): Promise<string | null>;
  artifact(scope: string, kind: WikiDatasetSearchKind): Promise<string | null>;
}>;

function unusable(search: PublishedSearch, message: string, cause?: unknown): WikiDatasetUnavailableError {
  return new WikiDatasetUnavailableError(`${message} of ${search.description}`, { key: search.key, cause });
}

/** A builtin Dataset's search, whose resources carry its version key as their source. */
function builtinDatasetSearch(dataset: PinnedWikiDataset): PublishedSearch {
  return {
    owner: dataset,
    source: dataset.datasetId.slice(BUILTIN_WIKI_DATASET_ID_PREFIX.length) as ConcreteVersionKey,
    key: wikiDatasetKeys.dataset(dataset.manifestRevision),
    description: dataset.datasetId,
    manifest: () => dataset.resource(WIKI_DATASET_RESOURCES.searchManifest),
    artifact: (scope, kind) => dataset.search(scope, kind),
  };
}

/** The search of every Workshop entry a catalog publishes; null when it publishes none. */
function catalogWorkshopSearch(catalog: PinnedWikiCatalog): PublishedSearch | null {
  const search = catalog.workshopSearch;
  return search === null ? null : {
    owner: search,
    source: WORKSHOP_SEARCH_SOURCE,
    key: wikiDatasetKeys.catalog(catalog.revision),
    description: 'the catalog\'s Workshop search',
    manifest: search.manifest,
    artifact: search.artifact,
  };
}

type VerifiedSearchManifest = Readonly<{ manifest: CatalogSearchManifest; resource: CatalogSearchResource }>;

const searchManifests = new WeakMap<object, VerifiedSearchManifest | null>();

/**
 * A search manifest, read, hashed and decoded under its source's admission,
 * and verified as every search provider verifies one: its search revision is
 * the one its own descriptor hashes to. Null when no manifest is published.
 * Pinned owners outlive requests, so they keep only a verified result; a read
 * in progress is shared within its own request.
 */
async function publishedSearchManifest(search: PublishedSearch): Promise<VerifiedSearchManifest | null> {
  if (searchManifests.has(search.owner)) return searchManifests.get(search.owner) ?? null;
  const verified = await catalogRequestLoads(`search-manifest:${search.key}`, async () => {
    const text = await search.manifest();
    if (text === null) return null;
    try {
      return await decodeCatalogSearchManifestResource(
        search.source,
        null,
        utf8.encode(text),
        catalogSearchPolicyOf(search.source),
      );
    } catch (error) {
      throw unusable(search, `Search manifest is not a verified ${search.source} manifest`, error);
    }
  });
  searchManifests.set(search.owner, verified);
  return verified;
}

/** The verified manifest of a search that must be published. */
async function requiredSearchManifest(search: PublishedSearch): Promise<VerifiedSearchManifest> {
  const manifest = await publishedSearchManifest(search);
  if (manifest === null) throw unusable(search, 'Missing search manifest');
  return manifest;
}

/** The verified search revision of a search that must be published. */
async function requiredSearchRevision(search: PublishedSearch): Promise<`sha256:${string}`> {
  // Decoding verified it equal to the SHA-256 its descriptor hashes to.
  return (await requiredSearchManifest(search)).manifest.data.searchRevision as `sha256:${string}`;
}

/**
 * The resources of one published search in the builtin formats, under its
 * source's admission and with the same verification as the deployment's
 * assets.
 */
function publishedSearchResources(search: PublishedSearch): SearchResources {
  const policy = catalogSearchPolicyOf(search.source);

  return Object.freeze({
    loadManifest: () => requiredSearchManifest(search),
    async loadArtifact(scope, kind, _request, manifest) {
      const [loadedManifest, text] = await Promise.all([
        manifest ?? requiredSearchManifest(search).then((loaded) => loaded.manifest),
        search.artifact(scope, WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[kind]),
      ]);
      if (text === null) throw unusable(search, `Missing ${scope}.${kind} search artifact`);
      try {
        return await decodeCatalogSearchArtifactResource(
          search.source,
          scope,
          kind,
          utf8.encode(text),
          loadedManifest,
          policy,
        );
      } catch (error) {
        throw unusable(search, `Unusable ${scope}.${kind} search artifact`, error);
      }
    },
  } satisfies SearchResources);
}

/**
 * The search resources of builtin Datasets by version. `datasetOf` chooses
 * the Dataset: the request's pinned current one, or the one a URL names.
 */
function createDatasetSearchAssets(
  datasetOf: (version: ConcreteVersionKey) => Promise<PinnedWikiDataset>,
): CatalogSearchAssets {
  return Object.freeze({
    async loadSearchRevision(version: ConcreteVersionKey) {
      return requiredSearchRevision(builtinDatasetSearch(await datasetOf(version)));
    },
    async loadManifest(version: ConcreteVersionKey, request?: Request) {
      return publishedSearchResources(builtinDatasetSearch(await datasetOf(version))).loadManifest(request);
    },
    async loadArtifact(version, scope: CatalogSearchScope, kind, request, manifest) {
      return publishedSearchResources(builtinDatasetSearch(await datasetOf(version)))
        .loadArtifact(scope, kind, request, manifest);
    },
  } satisfies CatalogSearchAssets);
}

async function currentBuiltinDataset(reader: WikiDatasetReader, version: ConcreteVersionKey): Promise<PinnedWikiDataset> {
  const datasetId = builtinWikiDatasetId(version);
  const dataset = await reader.dataset(datasetId);
  if (dataset === null) throw new WikiDatasetNotListedError(datasetId);
  return dataset;
}

/** Search resources of the builtin Datasets the request's pinned catalog lists. */
export function createCurrentDatasetSearchAssets(reader: WikiDatasetReader): CatalogSearchAssets {
  return createDatasetSearchAssets((version) => currentBuiltinDataset(reader, version));
}

/**
 * Search resources named by a Dataset manifest revision. The revision may be
 * past retention (`410`) or name another Dataset (`404`); otherwise every
 * resource comes from that manifest, whatever the pointer names now.
 */
export function createDatasetSearchResourceLocator(reader: WikiDatasetReader): CatalogSearchResourceLocator {
  return async (version, token) => {
    const dataset = await reader.datasetAt(token);
    if (dataset === null) return 410;
    if (dataset.datasetId !== builtinWikiDatasetId(version)) return 404;
    return createDatasetSearchAssets(async () => dataset);
  };
}

/**
 * Workshop search resources named by a catalog revision. The revision may be
 * past retention (`410`) or name a catalog that publishes no Workshop search
 * (`404`); otherwise every resource comes from that catalog, whatever the
 * pointer names now.
 */
export function createWorkshopSearchResourceLocator(reader: WikiDatasetReader): SearchResourceLocator {
  return async (token, scope) => {
    const catalog = await reader.catalogAt(token);
    if (catalog === null) return 410;
    const search = catalogWorkshopSearch(catalog);
    if (search === null) return 404;
    if (scope !== undefined && !Object.hasOwn((await requiredSearchManifest(search)).manifest.data.scopes, scope)) return 404;
    return publishedSearchResources(search);
  };
}

/** The search session of the version's current Dataset: its verified search revision and its manifest revision. */
export async function loadDatasetSearchSession(
  reader: WikiDatasetReader,
  version: VersionKey,
): Promise<CatalogSearchSession> {
  const dataset = await currentBuiltinDataset(reader, version);
  const search = builtinDatasetSearch(dataset);
  return { sourceVersion: search.source, searchRevision: await requiredSearchRevision(search), token: dataset.manifestRevision };
}

/**
 * The Workshop search session of the request's catalog: its verified search
 * revision and the catalog revision, when this scope was published.
 */
export async function loadCatalogWorkshopSearchSession(reader: WikiDatasetReader, scope: WikiEntrySearchScope): Promise<CatalogSearchSession | null> {
  const catalog = await reader.catalog();
  const search = catalogWorkshopSearch(catalog);
  if (search === null) return null;
  const { manifest } = await requiredSearchManifest(search);
  const available = searchShardPrefixes(scope, Object.keys(manifest.data.scopes)).length > 0;
  return available
    ? { sourceVersion: search.source, searchRevision: manifest.data.searchRevision as `sha256:${string}`, token: catalog.revision }
    : null;
}
