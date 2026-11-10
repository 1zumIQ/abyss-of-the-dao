import 'server-only';

import { catalogSearchArtifactPolicy } from '@daoyuan/content/search';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId, wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
  type CatalogSearchAssets,
} from '@daoyuan/data/search';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { createCatalogSearchRevisionDescriptor } from '@daoyuan/search/contracts';
import { hashSearchResourceBytes } from '@daoyuan/search/resource';

import type { CatalogSearchResourceLocator } from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';

/** The named Dataset resource that holds a builtin Dataset's search manifest. */
const SEARCH_MANIFEST_RESOURCE = 'search-manifest';
/** Search artifact kinds as the Dataset names them. */
const DATASET_SEARCH_KINDS = { orama: 'orama', legacy: 'documents' } as const;

const utf8 = new TextEncoder();

function unusable(dataset: PinnedWikiDataset, message: string, cause?: unknown): WikiDatasetUnavailableError {
  return new WikiDatasetUnavailableError(`${message} of ${dataset.datasetId}`, {
    key: wikiDatasetKeys.dataset(dataset.manifestRevision),
    cause,
  });
}

function decodeDeclaredManifest(text: string) {
  const decoded = catalogSearchArtifactPolicy.manifest.safeDecode(JSON.parse(text) as unknown);
  if (!decoded.success) throw new Error('Invalid Catalog search manifest', { cause: decoded.error });
  return decoded.data;
}

const searchRevisions = new WeakMap<PinnedWikiDataset, Promise<`sha256:${string}`>>();

/**
 * The search revision a Dataset's search manifest declares, verified against
 * the manifest's own descriptor as every search provider verifies it.
 */
function datasetSearchRevision(
  dataset: PinnedWikiDataset,
  version: ConcreteVersionKey,
): Promise<`sha256:${string}`> {
  let revision = searchRevisions.get(dataset);
  if (revision === undefined) {
    revision = (async () => {
      const manifest = await dataset.decodedResource(SEARCH_MANIFEST_RESOURCE, decodeDeclaredManifest);
      if (manifest === null) throw unusable(dataset, 'Missing search manifest');
      const descriptor = createCatalogSearchRevisionDescriptor(manifest);
      if (
        manifest.data.sourceVersion !== version
        || await hashSearchResourceBytes(utf8.encode(canonicalizeJson(descriptor))) !== manifest.data.searchRevision
      ) {
        throw unusable(dataset, `Search manifest is not a verified ${version} manifest`);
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

/**
 * The search resources of builtin Datasets in their existing formats, with
 * the same verification as the deployment's assets. `datasetOf` chooses the
 * Dataset: the request's pinned current one, or the one a URL names.
 */
function createDatasetSearchAssets(
  datasetOf: (version: ConcreteVersionKey) => Promise<PinnedWikiDataset>,
): CatalogSearchAssets {
  async function loadManifest(version: ConcreteVersionKey) {
    const dataset = await datasetOf(version);
    const [revision, text] = await Promise.all([
      datasetSearchRevision(dataset, version),
      dataset.resource(SEARCH_MANIFEST_RESOURCE),
    ]);
    if (text === null) throw unusable(dataset, 'Missing search manifest');
    try {
      return await decodeCatalogSearchManifestResource(version, revision, utf8.encode(text));
    } catch (error) {
      throw unusable(dataset, 'Unusable search manifest', error);
    }
  }

  return Object.freeze({
    async loadSearchRevision(version: ConcreteVersionKey) {
      return datasetSearchRevision(await datasetOf(version), version);
    },
    loadManifest,
    async loadArtifact(version, scope, kind, _request, manifest) {
      const dataset = await datasetOf(version);
      const [loadedManifest, text] = await Promise.all([
        manifest ?? loadManifest(version).then((loaded) => loaded.manifest),
        dataset.search(scope, DATASET_SEARCH_KINDS[kind]),
      ]);
      if (text === null) throw unusable(dataset, `Missing ${scope}.${kind} search artifact`);
      try {
        return await decodeCatalogSearchArtifactResource(version, scope, kind, utf8.encode(text), loadedManifest);
      } catch (error) {
        throw unusable(dataset, `Unusable ${scope}.${kind} search artifact`, error);
      }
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

/** The search session of the version's current Dataset: its search revision and its manifest revision. */
export async function loadDatasetSearchSession(
  reader: WikiDatasetReader,
  version: VersionKey,
): Promise<CatalogSearchSession> {
  const dataset = await currentBuiltinDataset(reader, version);
  return {
    sourceVersion: version,
    searchRevision: await datasetSearchRevision(dataset, version),
    token: dataset.manifestRevision,
  };
}
