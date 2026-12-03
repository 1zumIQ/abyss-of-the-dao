import 'server-only';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiDatasetManifest,
  type WikiDatasetPresentation,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
  type WikiResourceRevision,
  type WikiWorkshopCharacterIndex,
  type WikiWorkshopCitationIndex,
  type WikiWorkshopLoreIndex,
} from '@daoyuan/content/wiki-dataset';
import type { WikiDatasetId, WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';

/**
 * Reads published Wiki Datasets: `wiki:current` names a catalog, the catalog
 * names one manifest per Dataset and the Workshop indexes and search, and a
 * manifest names its entry documents, resources and search artifacts. See "KV consistency and ISR" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 *
 * The pointer decides what is current on every resolution; the caller's
 * request scope may reuse one resolution for a whole render. A browser
 * resource URL may instead name a catalog, a Dataset manifest or a resource
 * revision directly.
 *
 * Two memos, neither of which can outlive the pointer that selected a value:
 * settled values reached through an immutable, content-derived revision stay
 * in small bounded maps for the isolate, and loads in flight are shared only
 * inside the caller's request scope.
 */

/** Text reads of the published keys; null when a key holds no value. */
export type WikiDatasetReadStore = Readonly<{
  getPointer(): Promise<string | null>;
  /**
   * An immutable key that a published value references. It was written
   * before that reference, so no location has cached it as missing.
   */
  getReferenced(key: string): Promise<string | null>;
  /**
   * An immutable key that a request URL names. It may be past retention or
   * may never have existed, so a store caches its absence only briefly. A URL
   * that names a key before it is published can therefore hide it from a
   * later referenced read at that location for that brief time.
   */
  getRequested(key: string): Promise<string | null>;
}>;

/**
 * Shares one load per key among the callers of the current request, so a
 * request resolves the pointer once and reads each value once. Without it
 * every call loads. A load is never shared between requests: a runtime may
 * cancel one request's I/O while another request still awaits it.
 */
export type WikiDatasetRequestLoads = <T>(key: string, load: () => Promise<T>) => Promise<T>;

/**
 * The published bytes cannot be used right now: the pointer, a catalog, a
 * manifest or a value they reference is missing, unreadable or undecodable.
 * KV propagation is eventual, so a later read may succeed.
 */
export class WikiDatasetUnavailableError extends Error {
  readonly retryable = true;
  /** The key whose value is missing or unusable. */
  readonly key: string;

  constructor(message: string, options: Readonly<{ key: string; cause?: unknown }>) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'WikiDatasetUnavailableError';
    this.key = options.key;
  }
}

/** The published catalog does not list a Dataset; retrying does not change that. */
export class WikiDatasetNotListedError extends Error {
  readonly retryable = false;
  readonly datasetId: string;

  constructor(datasetId: string, options?: ErrorOptions) {
    super(`The published Wiki catalog does not list ${datasetId}`, options);
    this.name = 'WikiDatasetNotListedError';
    this.datasetId = datasetId;
  }
}

export type PinnedWikiDataset = Readonly<{
  datasetId: WikiDatasetId;
  manifestRevision: WikiResourceRevision;
  presentation: WikiDatasetPresentation;
  /** Every entry of the manifest, in its order. */
  entries: readonly WikiDatasetEntrySummary[];
  /**
   * The entry document, or null when the manifest has no entry of that ID and
   * kind. A document of another ID or kind is unusable, so a returned one is
   * always of that kind.
   */
  entry<Kind extends WikiEntryKind>(id: string, kind: Kind): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null>;
  /**
   * The entry's edition of an earlier release, by that release's version, or
   * null when the manifest lists no such edition of that ID and kind.
   */
  entryEdition<Kind extends WikiEntryKind>(
    id: string,
    kind: Kind,
    version: string,
  ): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null>;
  /** A named resource's stored text, or null when the manifest names no such resource. */
  resource(name: string): Promise<string | null>;
  /**
   * A named resource decoded once per resource revision. A name identifies
   * one format, so pass one decoder per name; a throwing decoder means the
   * bytes are unusable.
   */
  decodedResource<T>(name: string, decode: (text: string) => T): Promise<T | null>;
  /** A search artifact's stored text, or null when the manifest has none for that scope and kind. */
  search(scope: string, kind: WikiDatasetSearchReference['kind']): Promise<string | null>;
}>;

export type PinnedWikiCatalog = Readonly<{
  revision: WikiResourceRevision;
  fingerprint: WikiResourceRevision;
  datasets: readonly WikiCatalogDataset[];
  /** The Dataset this catalog lists under that ID, or null when it lists none. */
  dataset(datasetId: string): Promise<PinnedWikiDataset | null>;
  /**
   * The Workshop Dataset that publishes the entry with this ID, or null when
   * the catalog publishes no such entry.
   */
  workshopEntryDataset(entryId: string): Promise<PinnedWikiDataset | null>;
  /** Every public Workshop character; null when the catalog publishes none. Decoded once per revision. */
  workshopCharacters(): Promise<WikiWorkshopCharacterIndex | null>;
  /** Every public Workshop Lore entry; null when the catalog publishes none. Decoded once per revision. */
  workshopLore(): Promise<WikiWorkshopLoreIndex | null>;
  /**
   * Who cites whom among the published Workshop entries; null when the
   * catalog names no citation index. Decoded once per revision.
   */
  workshopCitations(): Promise<WikiWorkshopCitationIndex | null>;
  /**
   * The catalog's Workshop search, named by its manifest revision; null when
   * the catalog publishes none. The manifest's descriptors name its artifacts,
   * which `WikiDatasetReader.searchArtifactAt` reads.
   */
  workshopSearch: Readonly<{
    manifestRevision: WikiResourceRevision;
    manifest(): Promise<string>;
  }> | null;
}>;

export type WikiDatasetReader = Readonly<{
  catalog(): Promise<PinnedWikiCatalog>;
  dataset(datasetId: string): Promise<PinnedWikiDataset | null>;
  /**
   * The catalog that a resource URL pins, read without the pointer. Null when
   * its key holds no value: the URL may name a catalog past retention.
   */
  catalogAt(revision: WikiResourceRevision): Promise<PinnedWikiCatalog | null>;
  /**
   * The Dataset manifest that a resource URL pins, read without the pointer
   * or a catalog listing, so the caller checks its `datasetId`. Null when its
   * key holds no value.
   */
  datasetAt(revision: WikiResourceRevision): Promise<PinnedWikiDataset | null>;
  /**
   * A resource that a URL names by revision, read without the pointer or a
   * catalog. Null when its key holds no value: the URL may name a resource
   * past retention, or none. Every kind of named resource shares this key
   * space, so the caller identifies the text, and nothing is kept for later
   * requests. A URL naming a resource not yet published, such as a predictable
   * Workshop index, briefly hides it from referenced reads at that location.
   */
  resourceAt(revision: WikiResourceRevision): Promise<string | null>;
  /**
   * A search artifact by the revision and scope a verified search manifest
   * names. It was written before that manifest, so a missing value is
   * unusable, like any referenced value.
   */
  searchArtifactAt(revision: WikiResourceRevision, scope: string): Promise<string>;
}>;

export type WikiDatasetReaderOptions = Readonly<{
  store: WikiDatasetReadStore;
  request?: WikiDatasetRequestLoads;
}>;

/** How a value was reached: through a published reference, or named by a request URL. */
type Reach = 'referenced' | 'requested';

const CATALOG_CACHE_SIZE = 4;
const MANIFEST_CACHE_SIZE = 16;
const RESOURCE_CACHE_SIZE = 32;
const ENTRY_CACHE_SIZE = 32;

/** A least-recently-used map of settled values. */
function createBoundedCache<Value>(capacity: number) {
  const values = new Map<string, Value>();
  return Object.freeze({
    get(key: string): Value | undefined {
      const cached = values.get(key);
      if (cached === undefined) return undefined;
      values.delete(key);
      values.set(key, cached);
      return cached;
    },
    set(key: string, value: Value): void {
      values.delete(key);
      values.set(key, value);
      for (const oldest of values.keys()) {
        if (values.size <= capacity) break;
        values.delete(oldest);
      }
    },
  });
}

type EnvelopeCodec<Data> = Readonly<{
  safeDecodeJson(raw: string): { success: true; data: { data: Data } } | { success: false; error: unknown };
}>;

const loadEveryTime: WikiDatasetRequestLoads = (_key, load) => load();

export function createWikiDatasetReader(options: WikiDatasetReaderOptions): WikiDatasetReader {
  const { store } = options;
  const shareInRequest = options.request ?? loadEveryTime;
  const catalogs = createBoundedCache<PinnedWikiCatalog>(CATALOG_CACHE_SIZE);
  const datasets = createBoundedCache<PinnedWikiDataset>(MANIFEST_CACHE_SIZE);
  const entryIndexes = createBoundedCache<Readonly<{ datasets: Readonly<Record<string, string>> }>>(
    CATALOG_CACHE_SIZE,
  );
  const characterIndexes = createBoundedCache<WikiWorkshopCharacterIndex>(CATALOG_CACHE_SIZE);
  const loreIndexes = createBoundedCache<WikiWorkshopLoreIndex>(CATALOG_CACHE_SIZE);
  const citationIndexes = createBoundedCache<WikiWorkshopCitationIndex>(CATALOG_CACHE_SIZE);
  const resources = createBoundedCache<Readonly<{ decode: (text: string) => unknown; value: unknown }>>(
    RESOURCE_CACHE_SIZE,
  );
  const documents = createBoundedCache<WikiEntryDocument>(ENTRY_CACHE_SIZE);

  /**
   * A settled value from the isolate's memo, else one load per request whose
   * value is kept once it settles. A load that finds no value keeps nothing.
   */
  async function remember<Value extends object>(
    cache: ReturnType<typeof createBoundedCache<Value>>,
    key: string,
    reach: Reach,
    load: () => Promise<Value | null>,
  ): Promise<Value | null> {
    return cache.get(key) ?? shareInRequest(`${reach}:${key}`, async () => {
      const value = await load();
      if (value !== null) cache.set(key, value);
      return value;
    });
  }

  async function readOptional(key: string, load: () => Promise<string | null>): Promise<string | null> {
    try {
      return await load();
    } catch (error) {
      if (error instanceof WikiDatasetUnavailableError) throw error;
      throw new WikiDatasetUnavailableError(`Cannot read ${key}`, { key, cause: error });
    }
  }

  async function read(key: string, load: () => Promise<string | null>): Promise<string> {
    const text = await readOptional(key, load);
    if (text === null) throw new WikiDatasetUnavailableError(`Missing published value ${key}`, { key });
    return text;
  }

  const readImmutable = (key: string) => read(key, () => store.getReferenced(key));
  /**
   * A referenced value must exist. A requested one may be gone, which its
   * caller answers differently from unusable bytes.
   */
  const readReached = (key: string, reach: Reach) => reach === 'referenced'
    ? readImmutable(key)
    : readOptional(key, () => store.getRequested(key));

  function decode<Data>(codec: EnvelopeCodec<Data>, key: string, text: string): Data {
    const decoded = codec.safeDecodeJson(text);
    if (!decoded.success) {
      throw new WikiDatasetUnavailableError(`Undecodable published value ${key}`, { key, cause: decoded.error });
    }
    return decoded.data.data;
  }

  /** A resource Envelope a catalog names, decoded once per revision; null when the catalog names none. */
  async function catalogResource<Data extends object>(
    cache: ReturnType<typeof createBoundedCache<Data>>,
    codec: EnvelopeCodec<Data>,
    revision: WikiResourceRevision | undefined,
  ): Promise<Data | null> {
    if (revision === undefined) return null;
    const key = wikiDatasetKeys.resource(revision);
    return remember(cache, key, 'referenced', async () => decode(codec, key, await readImmutable(key)));
  }

  /** Reads the search artifacts these references name, by scope and kind. */
  function searchArtifacts(references: readonly WikiDatasetSearchReference[]) {
    const byScopeAndKind = new Map(references.map((reference) => [`${reference.scope}:${reference.kind}`, reference]));
    return async (scope: string, kind: WikiDatasetSearchReference['kind']): Promise<string | null> => {
      const reference = byScopeAndKind.get(`${scope}:${kind}`);
      return reference === undefined
        ? null
        : readImmutable(wikiDatasetKeys.search(reference.resource, reference.scope));
    };
  }

  function pinWorkshopSearch(search: WikiCatalog['workshopSearch']): PinnedWikiCatalog['workshopSearch'] {
    if (search === undefined) return null;
    return Object.freeze({
      manifestRevision: search.manifest,
      manifest: () => readImmutable(wikiDatasetKeys.resource(search.manifest)),
    });
  }

  function pinDataset(revision: WikiResourceRevision, manifest: WikiDatasetManifest): PinnedWikiDataset {
    const manifestKey = wikiDatasetKeys.dataset(revision);
    const entries = new Map<string, WikiDatasetEntrySummary>(
      manifest.entries.map((entry) => [`${entry.kind}:${entry.id}`, entry]),
    );
    const named = new Map(manifest.resources.map(({ name, resource }) => [name, resource]));

    function resourceKey(name: string): string | null {
      const resource = named.get(name);
      return resource === undefined ? null : wikiDatasetKeys.resource(resource);
    }

    async function readDocument<Kind extends WikiEntryKind>(
      id: string,
      kind: Kind,
      revision: WikiResourceRevision,
    ): Promise<Extract<WikiEntryDocument, { kind: Kind }>> {
      const key = wikiDatasetKeys.entry(revision);
      // A referenced document always exists, so the memo never returns null.
      const document = (await remember(
        documents,
        key,
        'referenced',
        async () => decode(wikiEntryDocumentCodec, key, await readImmutable(key)),
      ))!;
      if (document.id !== id || document.kind !== kind) {
        throw new WikiDatasetUnavailableError(
          `${key} is not the ${kind} entry ${id} that ${manifestKey} references`,
          { key },
        );
      }
      return document as Extract<WikiEntryDocument, { kind: Kind }>;
    }

    return Object.freeze({
      datasetId: manifest.datasetId,
      manifestRevision: revision,
      presentation: manifest.presentation,
      entries: manifest.entries,
      async entry<Kind extends WikiEntryKind>(
        id: string,
        kind: Kind,
      ): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null> {
        const summary = entries.get(`${kind}:${id}`);
        return summary === undefined ? null : readDocument(id, kind, summary.document);
      },
      async entryEdition<Kind extends WikiEntryKind>(
        id: string,
        kind: Kind,
        version: string,
      ): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null> {
        const edition = entries.get(`${kind}:${id}`)?.editions?.find(({ source }) => source.version === version);
        if (edition === undefined) return null;
        const document = await readDocument(id, kind, edition.document);
        const [source] = document.sources;
        if (source?.kind !== 'workshop' || source.version !== version) {
          const key = wikiDatasetKeys.entry(edition.document);
          throw new WikiDatasetUnavailableError(
            `${key} is not the edition of release ${version} that ${manifestKey} references`,
            { key },
          );
        }
        return document;
      },
      async resource(name: string): Promise<string | null> {
        const key = resourceKey(name);
        return key === null ? null : readImmutable(key);
      },
      async decodedResource<T>(name: string, decodeText: (text: string) => T): Promise<T | null> {
        const key = resourceKey(name);
        if (key === null) return null;
        // Keyed by name too: a name identifies the format its bytes are decoded from.
        const decodeResource = async () => {
          const text = await readImmutable(key);
          try {
            return { decode: decodeText, value: decodeText(text) };
          } catch (error) {
            throw new WikiDatasetUnavailableError(`Unusable ${name} resource ${key}`, { key, cause: error });
          }
        };
        const cached = (await remember(resources, `${name}:${key}`, 'referenced', decodeResource))!;
        return (cached.decode === decodeText ? cached : await decodeResource()).value as T;
      },
      search: searchArtifacts(manifest.search),
    });
  }

  function loadManifest(revision: WikiResourceRevision, reach: 'referenced'): Promise<PinnedWikiDataset>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiDataset | null>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiDataset | null> {
    const key = wikiDatasetKeys.dataset(revision);
    return remember(datasets, key, reach, async () => {
      const text = await readReached(key, reach);
      return text === null ? null : pinDataset(revision, decode(wikiDatasetManifestCodec, key, text));
    });
  }

  async function loadDataset(listed: WikiCatalogDataset): Promise<PinnedWikiDataset> {
    const dataset = await loadManifest(listed.manifest, 'referenced');
    if (dataset.datasetId !== listed.datasetId) {
      const key = wikiDatasetKeys.dataset(listed.manifest);
      throw new WikiDatasetUnavailableError(`${key} does not describe ${listed.datasetId}`, { key });
    }
    return dataset;
  }

  function loadCatalog(revision: WikiResourceRevision, reach: 'referenced'): Promise<PinnedWikiCatalog>;
  function loadCatalog(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiCatalog | null>;
  function loadCatalog(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiCatalog | null> {
    const key = wikiDatasetKeys.catalog(revision);
    return remember(catalogs, key, reach, async () => {
      const text = await readReached(key, reach);
      if (text === null) return null;
      const catalog = decode(wikiCatalogCodec, key, text);
      const listed = new Map(catalog.datasets.map((dataset) => [dataset.datasetId, dataset]));
      async function dataset(datasetId: string): Promise<PinnedWikiDataset | null> {
        const found = listed.get(datasetId);
        return found === undefined ? null : loadDataset(found);
      }
      return Object.freeze({
        revision,
        fingerprint: catalog.fingerprint,
        datasets: catalog.datasets,
        dataset,
        async workshopEntryDataset(entryId: string): Promise<PinnedWikiDataset | null> {
          const index = await catalogResource(entryIndexes, wikiWorkshopEntryIndexCodec, catalog.workshopEntries);
          const datasetId = index !== null && Object.hasOwn(index.datasets, entryId)
            ? index.datasets[entryId]
            : undefined;
          return datasetId === undefined ? null : dataset(datasetId);
        },
        workshopCharacters: () => catalogResource(
          characterIndexes,
          wikiWorkshopCharacterIndexCodec,
          catalog.workshopCharacters,
        ),
        workshopLore: () => catalogResource(loreIndexes, wikiWorkshopLoreIndexCodec, catalog.workshopLore),
        workshopCitations: () => catalogResource(
          citationIndexes,
          wikiWorkshopCitationIndexCodec,
          catalog.workshopCitations,
        ),
        workshopSearch: pinWorkshopSearch(catalog.workshopSearch),
      });
    });
  }

  async function resolveCatalog(): Promise<PinnedWikiCatalog> {
    const key = wikiDatasetKeys.current;
    const pointer = decode(wikiCurrentPointerCodec, key, await read(key, () => store.getPointer()));
    return loadCatalog(pointer.catalog, 'referenced');
  }

  const catalog = () => shareInRequest(wikiDatasetKeys.current, resolveCatalog);
  return Object.freeze({
    catalog,
    async dataset(datasetId: string): Promise<PinnedWikiDataset | null> {
      return (await catalog()).dataset(datasetId);
    },
    catalogAt: (revision: WikiResourceRevision) => loadCatalog(revision, 'requested'),
    datasetAt: (revision: WikiResourceRevision) => loadManifest(revision, 'requested'),
    resourceAt(revision: WikiResourceRevision) {
      const key = wikiDatasetKeys.resource(revision);
      return shareInRequest(`requested:${key}`, () => readReached(key, 'requested'));
    },
    searchArtifactAt: (revision: WikiResourceRevision, scope: string) => (
      readImmutable(wikiDatasetKeys.search(revision, scope))
    ),
  });
}
