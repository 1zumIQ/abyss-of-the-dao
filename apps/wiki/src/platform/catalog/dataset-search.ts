import 'server-only';

import type { CatalogSearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import {
  WIKI_DATASET_RESOURCES,
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  builtinWikiDatasetId,
  wikiDatasetKeys,
} from '@daoyuan/content/wiki-dataset';
import { BUILTIN_WIKI_DATASET_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import type { CatalogSearchManifest } from '@daoyuan/search/contracts';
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
import {
  catalogSearchPolicyOf,
  isWorkshopSearchSource,
  type CatalogSearchSource,
} from '@/shared/search/search-source';

const utf8 = new TextEncoder();

function unusable(dataset: PinnedWikiDataset, message: string, cause?: unknown): WikiDatasetUnavailableError {
  return new WikiDatasetUnavailableError(`${message} of ${dataset.datasetId}`, {
    key: wikiDatasetKeys.dataset(dataset.manifestRevision),
    cause,
  });
}

/**
 * The source a Dataset's search resources carry: a builtin Dataset's version
 * key, a Workshop Dataset's own ID.
 */
function searchSourceOf({ datasetId }: PinnedWikiDataset): CatalogSearchSource {
  return isWorkshopSearchSource(datasetId)
    ? datasetId
    : datasetId.slice(BUILTIN_WIKI_DATASET_ID_PREFIX.length) as ConcreteVersionKey;
}

type VerifiedSearchManifest = Readonly<{ manifest: CatalogSearchManifest; resource: CatalogSearchResource }>;

const searchManifests = new WeakMap<PinnedWikiDataset, Promise<VerifiedSearchManifest | null>>();

/**
 * A Dataset's search manifest, read, hashed and decoded once per pinned
 * Dataset under its source's admission, and verified as every search
 * provider verifies one: its search revision is the one its own descriptor
 * hashes to. Null when the Dataset publishes no search manifest.
 */
function publishedSearchManifest(dataset: PinnedWikiDataset): Promise<VerifiedSearchManifest | null> {
  let loaded = searchManifests.get(dataset);
  if (loaded === undefined) {
    loaded = (async () => {
      const text = await dataset.resource(WIKI_DATASET_RESOURCES.searchManifest);
      if (text === null) return null;
      const source = searchSourceOf(dataset);
      try {
        return await decodeCatalogSearchManifestResource(source, null, utf8.encode(text), catalogSearchPolicyOf(source));
      } catch (error) {
        throw unusable(dataset, `Search manifest is not a verified ${source} manifest`, error);
      }
    })();
    searchManifests.set(dataset, loaded);
    loaded.catch(() => {
      if (searchManifests.get(dataset) === loaded) searchManifests.delete(dataset);
    });
  }
  return loaded;
}

/** The verified search revision of a Dataset's search manifest; null without one. */
async function publishedSearchRevision(dataset: PinnedWikiDataset): Promise<`sha256:${string}` | null> {
  const verified = await publishedSearchManifest(dataset);
  // Decoding verified it equal to the SHA-256 its descriptor hashes to.
  return verified === null ? null : verified.manifest.data.searchRevision as `sha256:${string}`;
}

/** The verified search manifest of a Dataset that must publish search. */
async function datasetSearchManifest(dataset: PinnedWikiDataset): Promise<VerifiedSearchManifest> {
  const manifest = await publishedSearchManifest(dataset);
  if (manifest === null) throw unusable(dataset, 'Missing search manifest');
  return manifest;
}

async function datasetSearchRevision(dataset: PinnedWikiDataset): Promise<`sha256:${string}`> {
  const revision = await publishedSearchRevision(dataset);
  if (revision === null) throw unusable(dataset, 'Missing search manifest');
  return revision;
}

/**
 * The search resources of one pinned Dataset in the builtin formats, under
 * its source's admission and with the same verification as the deployment's
 * assets.
 */
function datasetSearchResources(dataset: PinnedWikiDataset): SearchResources {
  const source = searchSourceOf(dataset);
  const policy = catalogSearchPolicyOf(source);

  return Object.freeze({
    loadManifest: () => datasetSearchManifest(dataset),
    async loadArtifact(scope, kind, _request, manifest) {
      const [loadedManifest, text] = await Promise.all([
        manifest ?? datasetSearchManifest(dataset).then((loaded) => loaded.manifest),
        dataset.search(scope, WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[kind]),
      ]);
      if (text === null) throw unusable(dataset, `Missing ${scope}.${kind} search artifact`);
      try {
        return await decodeCatalogSearchArtifactResource(source, scope, kind, utf8.encode(text), loadedManifest, policy);
      } catch (error) {
        throw unusable(dataset, `Unusable ${scope}.${kind} search artifact`, error);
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
      return datasetSearchRevision(await datasetOf(version));
    },
    async loadManifest(version: ConcreteVersionKey, request?: Request) {
      return datasetSearchResources(await datasetOf(version)).loadManifest(request);
    },
    async loadArtifact(version, scope: CatalogSearchScope, kind, request, manifest) {
      return datasetSearchResources(await datasetOf(version)).loadArtifact(scope, kind, request, manifest);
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
 * Workshop search resources named by a Dataset manifest revision alone. The
 * revision may be past retention (`410`), or name a Dataset that is not a
 * Workshop one or publishes no search (`404`); otherwise every resource comes
 * from that manifest, whatever the pointer names now.
 */
export function createWorkshopSearchResourceLocator(reader: WikiDatasetReader): SearchResourceLocator {
  return async (token) => {
    const dataset = await reader.datasetAt(token);
    if (dataset === null) return 410;
    if (!isWorkshopSearchSource(dataset.datasetId) || await publishedSearchRevision(dataset) === null) return 404;
    return datasetSearchResources(dataset);
  };
}

/** The search session of a pinned Dataset: its verified search revision and its manifest revision. */
function pinnedDatasetSearchSession(
  dataset: PinnedWikiDataset,
  searchRevision: `sha256:${string}`,
): CatalogSearchSession {
  return { sourceVersion: searchSourceOf(dataset), searchRevision, token: dataset.manifestRevision };
}

/** The search session of the version's current Dataset. */
export async function loadDatasetSearchSession(
  reader: WikiDatasetReader,
  version: VersionKey,
): Promise<CatalogSearchSession> {
  const dataset = await currentBuiltinDataset(reader, version);
  return pinnedDatasetSearchSession(dataset, await datasetSearchRevision(dataset));
}

/**
 * The search session of a pinned Workshop Dataset; null when it publishes no
 * search, as a Dataset published before search or over the format's limits.
 */
export async function loadWorkshopSearchSession(dataset: PinnedWikiDataset): Promise<CatalogSearchSession | null> {
  const searchRevision = await publishedSearchRevision(dataset);
  return searchRevision === null ? null : pinnedDatasetSearchSession(dataset, searchRevision);
}
