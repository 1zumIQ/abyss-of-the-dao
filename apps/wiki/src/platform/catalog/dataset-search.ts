import 'server-only';

import type { CatalogSearchScope, WikiEntrySearchScope } from '@daoyuan/content/search';
import type { ConcreteVersionKey, VersionKey } from '@daoyuan/content/versioning';
import {
  WIKI_DATASET_RESOURCES,
  WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT,
  wikiDatasetKeys,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import { WORKSHOP_SEARCH_SOURCE } from '@daoyuan/content/workshop-search';
import { BUILTIN_WIKI_DATASET_ID_PREFIX } from '@daoyuan/content/workshop-identity';
import {
  WikiDatasetNotListedError,
  WikiDatasetUnavailableError,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';
import type { CatalogSearchAssets } from '@daoyuan/data/search';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  CATALOG_SEARCH_LIMITS,
  searchShardPrefixes,
  type CatalogSearchManifest,
} from '@daoyuan/search/contracts';
import {
  decodeCatalogSearchArtifactResource,
  decodeCatalogSearchManifestResource,
  hashSearchResourceBytes,
  type CatalogSearchArtifactKind,
  type CatalogSearchArtifactResource,
  type CatalogSearchResource,
} from '@daoyuan/search/resource';

import type {
  CatalogSearchResourceAssets,
  CatalogSearchResourceLocator,
  SearchResourceLocator,
  SearchResources,
} from '@/shared/search/search-http';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import { catalogSearchPolicyOf, type CatalogSearchSource } from '@/shared/search/search-source';

import { catalogRequestLoads } from './request-scope';

const utf8 = new TextEncoder();

/**
 * One published search in the builtin formats: a builtin Dataset's, or a
 * Workshop search. `owner` keys its verified manifest: for a Dataset's or a
 * catalog's search it is the pinned value that references it, so the manifest
 * is kept as long as that value; for a search a URL names it is an object of
 * that request alone, so nothing outlives the request.
 */
type PublishedSearch = Readonly<{
  owner: object;
  source: CatalogSearchSource;
  /** The key of the value that names the search, which an unusable resource reports. */
  key: string;
  description: string;
  /**
   * The resource revision the manifest's bytes must hash to, when one names
   * the manifest itself; null when a Dataset manifest names it by resource name.
   */
  manifestRevision: WikiResourceRevision | null;
  /** The manifest's stored text; null when none is published. */
  manifest(): Promise<string | null>;
  artifact(scope: string, kind: CatalogSearchArtifactKind): Promise<string | null>;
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
    manifestRevision: null,
    manifest: () => dataset.resource(WIKI_DATASET_RESOURCES.searchManifest),
    artifact: (scope, kind) => dataset.search(scope, WIKI_DATASET_SEARCH_KIND_OF_ARTIFACT[kind]),
  };
}

type VerifiedSearchManifest = Readonly<{ manifest: CatalogSearchManifest; resource: CatalogSearchResource }>;

const searchManifests = new WeakMap<object, VerifiedSearchManifest | null>();

/**
 * A search manifest hashed and decoded under its source's admission, and
 * verified as every search provider verifies one: its search revision is the
 * one its own descriptor hashes to.
 */
function verifySearchManifest(source: CatalogSearchSource, bytes: Uint8Array<ArrayBuffer>): Promise<VerifiedSearchManifest> {
  return runPromise(decodeCatalogSearchManifestResource(source, null, bytes, catalogSearchPolicyOf(source)));
}

type ManifestVerification =
  | Readonly<{ verified: true; manifest: VerifiedSearchManifest }>
  | Readonly<{ verified: false; error: unknown }>;

/**
 * Verifies manifest bytes stored under a resource revision, when one names
 * them. Every named resource is stored under the SHA-256 of its bytes, so
 * other bytes are unusable: the retryable reader error, wherever the revision
 * came from, and before whatever else decoding found. A verified manifest
 * already carries its bytes' SHA-256, so only bytes that failed are hashed here.
 */
async function verifyManifestBytes(
  source: CatalogSearchSource,
  revision: WikiResourceRevision | null,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<ManifestVerification> {
  let verification: ManifestVerification;
  try {
    verification = { verified: true, manifest: await verifySearchManifest(source, bytes) };
  } catch (error) {
    verification = { verified: false, error };
  }
  if (revision !== null) {
    const sha256 = verification.verified
      ? verification.manifest.resource.sha256
      : await runPromise(hashSearchResourceBytes(bytes));
    if (sha256 !== `sha256:${revision}`) {
      const key = wikiDatasetKeys.resource(revision);
      throw new WikiDatasetUnavailableError(`${key} does not hold the bytes its revision names`, { key });
    }
  }
  return verification;
}

/**
 * A search manifest, read and verified. Null when no manifest is published.
 * An owner may outlive its request, so it keeps only a verified result; a
 * read in progress is shared within its own request.
 */
async function publishedSearchManifest(search: PublishedSearch): Promise<VerifiedSearchManifest | null> {
  if (searchManifests.has(search.owner)) return searchManifests.get(search.owner) ?? null;
  const verified = await catalogRequestLoads(`search-manifest:${search.key}`, async () => {
    const text = await search.manifest();
    if (text === null) return null;
    const verification = await verifyManifestBytes(search.source, search.manifestRevision, utf8.encode(text));
    if (!verification.verified) {
      throw unusable(search, `Search manifest is not a verified ${search.source} manifest`, verification.error);
    }
    return verification.manifest;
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

/**
 * A Workshop search, named by its manifest revision: the catalog's, or one a
 * URL names. Its artifacts are those its verified manifest describes, which
 * are the ones the publishing catalog references and retention keeps.
 */
function workshopSearch(
  reader: WikiDatasetReader,
  owner: object,
  manifestRevision: WikiResourceRevision,
  manifest: () => Promise<string>,
): PublishedSearch {
  const search: PublishedSearch = {
    owner,
    source: WORKSHOP_SEARCH_SOURCE,
    key: wikiDatasetKeys.resource(manifestRevision),
    description: 'the Workshop search',
    manifestRevision,
    manifest,
    async artifact(scope, kind) {
      const { scopes } = (await requiredSearchManifest(search)).manifest.data;
      if (!Object.hasOwn(scopes, scope)) return null;
      return reader.searchArtifactAt(scopes[scope]!.artifacts[kind].sha256.slice('sha256:'.length), scope);
    },
  };
  return search;
}

/** The verified search revision of a search that must be published. */
async function requiredSearchRevision(search: PublishedSearch): Promise<`sha256:${string}`> {
  // Decoding verified it equal to the SHA-256 its descriptor hashes to.
  return (await requiredSearchManifest(search)).manifest.data.searchRevision as `sha256:${string}`;
}

/** An artifact's stored text with the manifest that describes it; unusable when none is stored. */
async function publishedArtifact(
  search: PublishedSearch,
  scope: string,
  kind: CatalogSearchArtifactKind,
  manifest: CatalogSearchManifest | undefined,
): Promise<Readonly<{ manifest: CatalogSearchManifest; bytes: Uint8Array<ArrayBuffer> }>> {
  const [loadedManifest, text] = await Promise.all([
    manifest ?? requiredSearchManifest(search).then((loaded) => loaded.manifest),
    search.artifact(scope, kind),
  ]);
  if (text === null) throw unusable(search, `Missing ${scope}.${kind} search artifact`);
  return { manifest: loadedManifest, bytes: utf8.encode(text) };
}

/**
 * One artifact of a published search, decoded under its source's admission
 * and with the same verification as the deployment's assets.
 */
async function decodedSearchArtifact(
  search: PublishedSearch,
  scope: string,
  kind: CatalogSearchArtifactKind,
  manifest?: CatalogSearchManifest,
): Promise<CatalogSearchArtifactResource> {
  const artifact = await publishedArtifact(search, scope, kind, manifest);
  try {
    return await runPromise(decodeCatalogSearchArtifactResource(
      search.source,
      scope,
      kind,
      artifact.bytes,
      artifact.manifest,
      catalogSearchPolicyOf(search.source),
    ));
  } catch (error) {
    throw unusable(search, `Unusable ${scope}.${kind} search artifact`, error);
  }
}

/**
 * One artifact of a published search as its URL serves it: bytes within the
 * artifact's budget whose SHA-256 is the one its verified manifest binds.
 * Those bytes are the ones that decode as the publisher verified them, and
 * every reader decodes them again, so serving them does not decode them.
 */
async function servedSearchArtifact(
  search: PublishedSearch,
  scope: string,
  kind: CatalogSearchArtifactKind,
  manifest?: CatalogSearchManifest,
): Promise<CatalogSearchResource> {
  const artifact = await publishedArtifact(search, scope, kind, manifest);
  const descriptor = Object.hasOwn(artifact.manifest.data.scopes, scope)
    ? artifact.manifest.data.scopes[scope]
    : undefined;
  if (descriptor === undefined) throw unusable(search, `Unusable ${scope}.${kind} search artifact`);
  const byteLimit = kind === 'orama' ? CATALOG_SEARCH_LIMITS.oramaBytes : CATALOG_SEARCH_LIMITS.legacyBytes;
  if (artifact.bytes.byteLength > byteLimit) {
    throw unusable(search, `Unusable ${scope}.${kind} search artifact`, new RangeError(
      `Catalog search resource exceeds its server budget of ${byteLimit} bytes`,
    ));
  }
  const sha256 = await runPromise(hashSearchResourceBytes(artifact.bytes));
  if (sha256 !== descriptor.artifacts[kind].sha256) {
    throw unusable(search, `Unusable ${scope}.${kind} search artifact`, new TypeError(
      `Catalog search ${scope}.${kind} bytes do not hash to the manifest's SHA-256`,
    ));
  }
  return Object.freeze({ bytes: artifact.bytes, sha256 });
}

/** The resources of one published search as its URLs serve them. */
function publishedSearchResources(search: PublishedSearch): SearchResources {
  return Object.freeze({
    loadManifest: () => requiredSearchManifest(search),
    loadArtifact: (scope, kind, _request, manifest) => servedSearchArtifact(search, scope, kind, manifest),
  } satisfies SearchResources);
}

/**
 * The search resources of the builtin Datasets the request's pinned catalog
 * lists, by version, decoded for server-side search.
 */
export function createCurrentDatasetSearchAssets(reader: WikiDatasetReader): CatalogSearchAssets {
  const searchOf = async (version: ConcreteVersionKey) => builtinDatasetSearch(await currentBuiltinDataset(reader, version));
  return Object.freeze({
    async loadSearchRevision(version: ConcreteVersionKey) {
      return requiredSearchRevision(await searchOf(version));
    },
    async loadManifest(version: ConcreteVersionKey) {
      return requiredSearchManifest(await searchOf(version));
    },
    async loadArtifact(version, scope: CatalogSearchScope, kind, _request, manifest) {
      return decodedSearchArtifact(await searchOf(version), scope, kind, manifest);
    },
  } satisfies CatalogSearchAssets);
}

async function currentBuiltinDataset(reader: WikiDatasetReader, version: ConcreteVersionKey): Promise<PinnedWikiDataset> {
  const datasetId = builtinWikiDatasetId(version);
  const dataset = await reader.dataset(datasetId);
  if (dataset === null) throw new WikiDatasetNotListedError(datasetId);
  return dataset;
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
    const resources = publishedSearchResources(builtinDatasetSearch(dataset));
    return Object.freeze({
      loadManifest: (_version, request) => resources.loadManifest(request),
      loadArtifact: (_version, scope, kind, request, manifest) => resources.loadArtifact(scope, kind, request, manifest),
    } satisfies CatalogSearchResourceAssets);
  };
}

/**
 * The Workshop search a URL token names: the manifest stored under that
 * revision. `410` when the key holds no value (past retention, or never
 * published); `404` when the bytes are another kind of resource. Bytes that
 * do not hash to the token are unusable: the retryable reader error, as on
 * the page that handed the token out.
 */
async function locateWorkshopSearch(reader: WikiDatasetReader, token: string): Promise<PublishedSearch | 404 | 410> {
  const text = await reader.resourceAt(token);
  if (text === null) return 410;
  // The revision is checked first, so unusable bytes never answer 404.
  const verification = await verifyManifestBytes(WORKSHOP_SEARCH_SOURCE, token, utf8.encode(text));
  if (!verification.verified) return 404;
  // A fresh owner: URL-named text is never kept beyond its request.
  const owner = {};
  searchManifests.set(owner, verification.manifest);
  return workshopSearch(reader, owner, token, async () => text);
}

/**
 * Workshop search resources named by a search manifest revision. Every
 * resource comes from that manifest, whatever the pointer names now and
 * whichever catalogs still reference it.
 */
export function createWorkshopSearchResourceLocator(reader: WikiDatasetReader): SearchResourceLocator {
  return async (token, scope) => {
    const search = await locateWorkshopSearch(reader, token);
    if (search === 404 || search === 410) return search;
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
 * revision and its manifest revision, when this scope was published.
 */
export async function loadCatalogWorkshopSearchSession(reader: WikiDatasetReader, scope: WikiEntrySearchScope): Promise<CatalogSearchSession | null> {
  const pinned = (await reader.catalog()).workshopSearch;
  if (pinned === null) return null;
  const search = workshopSearch(reader, pinned, pinned.manifestRevision, pinned.manifest);
  const { manifest } = await requiredSearchManifest(search);
  const available = searchShardPrefixes(scope, Object.keys(manifest.data.scopes)).length > 0;
  return available
    ? { sourceVersion: search.source, searchRevision: manifest.data.searchRevision as `sha256:${string}`, token: pinned.manifestRevision }
    : null;
}
