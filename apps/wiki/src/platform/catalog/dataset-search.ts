import 'server-only';

import type { CatalogSearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { WIKI_SEARCH_MANIFEST_RESOURCE } from '@daoyuan/content/workshop-search';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createCatalogSearchRevisionDescriptor, type CatalogSearchManifest } from '@daoyuan/search/contracts';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
  hashSearchResourceBytes,
  type SearchArtifactPolicy,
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

/** Search artifact kinds as the Dataset names them. */
const DATASET_SEARCH_KINDS = { orama: 'orama', legacy: 'documents' } as const;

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
    : datasetId.slice('builtin:'.length) as ConcreteVersionKey;
}

// One decoder per policy: the reader memoizes a named resource per decoder.
const manifestDecoders = new Map<SearchArtifactPolicy, (text: string) => CatalogSearchManifest>();

function manifestDecoder(policy: SearchArtifactPolicy): (text: string) => CatalogSearchManifest {
  let decode = manifestDecoders.get(policy);
  if (decode === undefined) {
    decode = (text) => {
      const decoded = policy.manifest.safeDecode(JSON.parse(text) as unknown);
      if (!decoded.success) throw new Error('Invalid Catalog search manifest', { cause: decoded.error });
      return decoded.data;
    };
    manifestDecoders.set(policy, decode);
  }
  return decode;
}

const searchRevisions = new WeakMap<PinnedWikiDataset, Promise<`sha256:${string}` | null>>();

/**
 * The search revision a Dataset's search manifest declares, verified against
 * the manifest's own descriptor as every search provider verifies it; null
 * when the Dataset publishes no search manifest.
 */
function publishedSearchRevision(dataset: PinnedWikiDataset): Promise<`sha256:${string}` | null> {
  let revision = searchRevisions.get(dataset);
  if (revision === undefined) {
    revision = (async () => {
      const source = searchSourceOf(dataset);
      const manifest = await dataset.decodedResource(
        WIKI_SEARCH_MANIFEST_RESOURCE,
        manifestDecoder(catalogSearchPolicyOf(source)),
      );
      if (manifest === null) return null;
      const descriptor = createCatalogSearchRevisionDescriptor(manifest);
      if (
        manifest.data.sourceVersion !== source
        || await hashSearchResourceBytes(utf8.encode(canonicalizeJson(descriptor))) !== manifest.data.searchRevision
      ) {
        throw unusable(dataset, `Search manifest is not a verified ${source} manifest`);
      }
      return manifest.data.searchRevision;
    })();
    searchRevisions.set(dataset, revision);
    revision.catch(() => {
      if (searchRevisions.get(dataset) === revision) searchRevisions.delete(dataset);
    });
  }
  return revision;
}

/** The verified search revision of a Dataset that must publish search. */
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

  async function loadManifest() {
    const [revision, text] = await Promise.all([
      datasetSearchRevision(dataset),
      dataset.resource(WIKI_SEARCH_MANIFEST_RESOURCE),
    ]);
    if (text === null) throw unusable(dataset, 'Missing search manifest');
    try {
      return await decodeCatalogSearchManifestResource(source, revision, utf8.encode(text), policy);
    } catch (error) {
      throw unusable(dataset, 'Unusable search manifest', error);
    }
  }

  return Object.freeze({
    loadManifest,
    async loadArtifact(scope, kind, _request, manifest) {
      const [loadedManifest, text] = await Promise.all([
        manifest ?? loadManifest().then((loaded) => loaded.manifest),
        dataset.search(scope, DATASET_SEARCH_KINDS[kind]),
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
