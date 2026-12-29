import 'server-only';

import * as Effect from 'effect/Effect';

import {
  wikiEntryOwnSource,
  parseWikiDatasetKey,
  WIKI_DATASET_RESOURCES,
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  wikiEntryFromStorage,
  wikiStoredEntryCodec,
  wikiWorkshopCharacterIndexCodec,
  wikiWorkshopCitationIndexCodec,
  wikiWorkshopEntryIndexCodec,
  wikiWorkshopLoreIndexCodec,
  type WikiCatalog,
  type WikiCatalogDataset,
  type WikiDatasetKeyKind,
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
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { VersionedEnvelopeStorageCodec } from '@daoyuan/schema/versioned-envelope';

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

/** Which published value a key names: the pointer, or the kind of an immutable key; null for any other key. */
export function wikiDatasetKeyResource(key: string): 'pointer' | WikiDatasetKeyKind | null {
  return key === wikiDatasetKeys.current ? 'pointer' : parseWikiDatasetKey(key)?.kind ?? null;
}

/** Many pages read the same published values, so reports group by the value that failed, not by the page. */
const WIKI_DATASET_COMPONENT = 'wiki_dataset';

export type WikiDatasetUnavailableReason =
  /** The Worker has no Dataset storage: no Workers runtime, or no binding. */
  | 'store-unavailable'
  /** Storage did not answer the read. */
  | 'unreadable'
  /** A published reference names a key that holds no value. */
  | 'missing'
  /** The value that should name the resource does not. */
  | 'not-listed'
  /** The stored bytes fail their format, size or verification. */
  | 'undecodable'
  /** The value is valid but is not the one its reference describes. */
  | 'mismatched';

/**
 * The published bytes cannot be used right now: the pointer, a catalog, a
 * manifest or a value they reference is missing, unreadable or undecodable.
 * KV propagation is eventual, so a later read may succeed.
 */
export class WikiDatasetUnavailableError extends Error {
  readonly _tag = 'WikiDatasetUnavailableError';
  readonly component = WIKI_DATASET_COMPONENT;
  readonly retryable = true;
  readonly reason: WikiDatasetUnavailableReason;
  /** The kind of value that failed, or a resource's fixed name; never an ID, key or revision. */
  readonly stage: string;
  /** The key whose value is missing or unusable. */
  readonly key: string;

  constructor(message: string, options: Readonly<{
    key: string;
    reason: WikiDatasetUnavailableReason;
    /** The resource's fixed name where the reader knows one; the kind its key names by default. */
    resource?: string | undefined;
    cause?: unknown;
  }>) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'WikiDatasetUnavailableError';
    this.reason = options.reason;
    this.stage = options.resource ?? wikiDatasetKeyResource(options.key) ?? 'unknown';
    this.key = options.key;
  }
}

/** The published catalog does not list a Dataset; retrying does not change that. */
export class WikiDatasetNotListedError extends Error {
  readonly _tag = 'WikiDatasetNotListedError';
  readonly component = WIKI_DATASET_COMPONENT;
  readonly reason = 'not-listed';
  readonly stage = 'dataset';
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
  /** The artifact the Dataset lists, available before loading either the search manifest or the artifact. */
  searchArtifactRevision(scope: string, kind: WikiDatasetSearchReference['kind']): WikiResourceRevision | null;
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
/**
 * Holds more than one whole version (v57 has 350 entries). A gallery on
 * an older manifest still reads every character of its version.
 */
const ENTRY_CACHE_SIZE = 512;

/** A least-recently-used map of settled values. */
export function createBoundedCache<Value>(capacity: number) {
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

/** What reading stored text needs of its codec. */
export type StoredTextCodec<Data> = Pick<VersionedEnvelopeStorageCodec<Data>, 'safeDecodeJson'>;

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
   * The request shares the load among its callers, so it runs as its own
   * Promise rather than in the fiber of the caller that started it.
   */
  function remember<Value extends object>(
    cache: ReturnType<typeof createBoundedCache<Value>>,
    key: string,
    reach: Reach,
    load: () => Effect.Effect<Value | null, unknown>,
  ): Effect.Effect<Value | null, unknown> {
    return Effect.suspend(() => {
      const cached = cache.get(key);
      if (cached !== undefined) return Effect.succeed(cached);
      return portStep(() => shareInRequest(`${reach}:${key}`, () => runPromise(load().pipe(
        Effect.map((value) => {
          if (value !== null) cache.set(key, value);
          return value;
        }),
      ))));
    });
  }

  function readOptional(
    key: string,
    load: () => Promise<string | null>,
    resource?: string,
  ): Effect.Effect<string | null, WikiDatasetUnavailableError> {
    return portStep(load).pipe(Effect.mapError((error) => (
      error instanceof WikiDatasetUnavailableError
        ? error
        : new WikiDatasetUnavailableError(`Cannot read ${key}`, { key, reason: 'unreadable', resource, cause: error })
    )));
  }

  function read(
    key: string,
    load: () => Promise<string | null>,
    resource?: string,
  ): Effect.Effect<string, WikiDatasetUnavailableError> {
    return readOptional(key, load, resource).pipe(Effect.flatMap((text) => (
      text === null
        ? Effect.fail(new WikiDatasetUnavailableError(`Missing published value ${key}`, { key, reason: 'missing', resource }))
        : Effect.succeed(text)
    )));
  }

  const readImmutable = (key: string, resource?: string) => read(key, () => store.getReferenced(key), resource);
  /**
   * A referenced value must exist. A requested one may be gone, which its
   * caller answers differently from unusable bytes.
   */
  const readReached = (key: string, reach: Reach) => reach === 'referenced'
    ? readImmutable(key)
    : readOptional(key, () => store.getRequested(key));

  function decode<Data>(
    codec: StoredTextCodec<Data>,
    key: string,
    text: string,
    resource?: string,
  ): Effect.Effect<Data, WikiDatasetUnavailableError> {
    const decoded = codec.safeDecodeJson(text);
    if (!decoded.success) {
      return Effect.fail(new WikiDatasetUnavailableError(`Undecodable published value ${key}`, {
        key, reason: 'undecodable', resource, cause: decoded.error,
      }));
    }
    return Effect.succeed(decoded.data.data);
  }

  /** A resource Envelope a catalog names, decoded once per revision; null when the catalog names none. */
  function catalogResource<Data extends object>(
    cache: ReturnType<typeof createBoundedCache<Data>>,
    codec: StoredTextCodec<Data>,
    resource: string,
    revision: WikiResourceRevision | undefined,
  ): Effect.Effect<Data | null, unknown> {
    if (revision === undefined) return Effect.succeed(null);
    const key = wikiDatasetKeys.resource(revision);
    return remember(cache, key, 'referenced', () => readImmutable(key, resource).pipe(
      Effect.flatMap((text) => decode(codec, key, text, resource)),
    ));
  }

  /** Reads the search artifacts these references name, by scope and kind. */
  function searchArtifacts(references: readonly WikiDatasetSearchReference[]): Pick<PinnedWikiDataset, 'search' | 'searchArtifactRevision'> {
    const byScopeAndKind = new Map(references.map(({ scope, kind, resource }) => [`${scope}:${kind}`, resource]));
    const searchArtifactRevision: PinnedWikiDataset['searchArtifactRevision'] = (scope, kind) => byScopeAndKind.get(`${scope}:${kind}`) ?? null;
    return {
      searchArtifactRevision,
      search(scope, kind) {
        const revision = searchArtifactRevision(scope, kind);
        return revision === null ? Promise.resolve(null) : runPromise(readImmutable(wikiDatasetKeys.search(revision, scope)));
      },
    };
  }

  function pinWorkshopSearch(search: WikiCatalog['workshopSearch']): PinnedWikiCatalog['workshopSearch'] {
    if (search === undefined) return null;
    return Object.freeze({
      manifestRevision: search.manifest,
      manifest: () => runPromise(readImmutable(wikiDatasetKeys.resource(search.manifest), WIKI_DATASET_RESOURCES.searchManifest)),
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

    function readDocument<Kind extends WikiEntryKind>(
      id: string,
      kind: Kind,
      revision: WikiResourceRevision,
    ): Effect.Effect<Extract<WikiEntryDocument, { kind: Kind }>, unknown> {
      const key = wikiDatasetKeys.entry(revision);
      return Effect.gen(function* () {
        // A referenced document always exists, so the memo never returns null.
        const document = (yield* remember(
          documents,
          key,
          'referenced',
          () => readImmutable(key).pipe(Effect.flatMap((text) => manifest.presentation.kind === 'builtin'
            ? Effect.map(decode(wikiStoredEntryCodec, key, text), wikiEntryFromStorage)
            : decode(wikiEntryDocumentCodec, key, text))),
        ))!;
        if (document.id !== id || document.kind !== kind) {
          return yield* Effect.fail(new WikiDatasetUnavailableError(
            `${key} is not the ${kind} entry ${id} that ${manifestKey} references`,
            { key, reason: 'mismatched' },
          ));
        }
        return document as Extract<WikiEntryDocument, { kind: Kind }>;
      });
    }

    return Object.freeze({
      datasetId: manifest.datasetId,
      manifestRevision: revision,
      presentation: manifest.presentation,
      entries: manifest.entries,
      entry<Kind extends WikiEntryKind>(
        id: string,
        kind: Kind,
      ): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null> {
        const summary = entries.get(`${kind}:${id}`);
        return summary === undefined ? Promise.resolve(null) : runPromise(readDocument(id, kind, summary.document));
      },
      entryEdition<Kind extends WikiEntryKind>(
        id: string,
        kind: Kind,
        version: string,
      ): Promise<Extract<WikiEntryDocument, { kind: Kind }> | null> {
        return runPromise(Effect.gen(function* () {
          const edition = entries.get(`${kind}:${id}`)?.editions?.find(({ source }) => source.version === version);
          if (edition === undefined) return null;
          const document = yield* readDocument(id, kind, edition.document);
          const source = wikiEntryOwnSource(document);
          if (source.kind !== 'workshop' || source.version !== version) {
            const key = wikiDatasetKeys.entry(edition.document);
            return yield* Effect.fail(new WikiDatasetUnavailableError(
              `${key} is not the edition of release ${version} that ${manifestKey} references`,
              { key, reason: 'mismatched' },
            ));
          }
          return document;
        }));
      },
      resource(name: string): Promise<string | null> {
        const key = resourceKey(name);
        return key === null ? Promise.resolve(null) : runPromise(readImmutable(key, name));
      },
      decodedResource<T>(name: string, decodeText: (text: string) => T): Promise<T | null> {
        const key = resourceKey(name);
        if (key === null) return Promise.resolve(null);
        // Keyed by name too: a name identifies the format its bytes are decoded from.
        const decodeResource = () => readImmutable(key, name).pipe(Effect.flatMap((text) => Effect.try({
          try: () => ({ decode: decodeText, value: decodeText(text) }),
          catch: (error) => new WikiDatasetUnavailableError(`Unusable ${name} resource ${key}`, {
            key, reason: 'undecodable', resource: name, cause: error,
          }),
        })));
        return runPromise(Effect.gen(function* () {
          const cached = (yield* remember(resources, `${name}:${key}`, 'referenced', decodeResource))!;
          return (cached.decode === decodeText ? cached : yield* decodeResource()).value as T;
        }));
      },
      ...searchArtifacts(manifest.search),
    });
  }

  function loadManifest(revision: WikiResourceRevision, reach: 'referenced'): Effect.Effect<PinnedWikiDataset, unknown>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Effect.Effect<PinnedWikiDataset | null, unknown>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Effect.Effect<PinnedWikiDataset | null, unknown> {
    const key = wikiDatasetKeys.dataset(revision);
    return remember(datasets, key, reach, () => readReached(key, reach).pipe(Effect.flatMap((text) => (
      text === null
        ? Effect.succeed(null)
        : Effect.map(decode(wikiDatasetManifestCodec, key, text), (manifest) => pinDataset(revision, manifest))
    ))));
  }

  function loadDataset(listed: WikiCatalogDataset): Effect.Effect<PinnedWikiDataset, unknown> {
    return loadManifest(listed.manifest, 'referenced').pipe(Effect.flatMap((dataset) => {
      if (dataset.datasetId !== listed.datasetId) {
        const key = wikiDatasetKeys.dataset(listed.manifest);
        return Effect.fail(new WikiDatasetUnavailableError(`${key} does not describe ${listed.datasetId}`, { key, reason: 'mismatched' }));
      }
      return Effect.succeed(dataset);
    }));
  }

  function pinCatalog(revision: WikiResourceRevision, catalog: WikiCatalog): PinnedWikiCatalog {
    const listed = new Map(catalog.datasets.map((dataset) => [dataset.datasetId, dataset]));
    function dataset(datasetId: string): Effect.Effect<PinnedWikiDataset | null, unknown> {
      const found = listed.get(datasetId);
      return found === undefined ? Effect.succeed(null) : loadDataset(found);
    }
    return Object.freeze({
      revision,
      fingerprint: catalog.fingerprint,
      datasets: catalog.datasets,
      dataset: (datasetId: string) => runPromise(dataset(datasetId)),
      workshopEntryDataset(entryId: string): Promise<PinnedWikiDataset | null> {
        return runPromise(Effect.gen(function* () {
          const index = yield* catalogResource(
            entryIndexes,
            wikiWorkshopEntryIndexCodec,
            'workshop-entries',
            catalog.workshopEntries,
          );
          const datasetId = index !== null && Object.hasOwn(index.datasets, entryId)
            ? index.datasets[entryId]
            : undefined;
          return datasetId === undefined ? null : yield* dataset(datasetId);
        }));
      },
      workshopCharacters: () => runPromise(catalogResource(
        characterIndexes,
        wikiWorkshopCharacterIndexCodec,
        'workshop-characters',
        catalog.workshopCharacters,
      )),
      workshopLore: () => runPromise(catalogResource(
        loreIndexes,
        wikiWorkshopLoreIndexCodec,
        'workshop-lore',
        catalog.workshopLore,
      )),
      workshopCitations: () => runPromise(catalogResource(
        citationIndexes,
        wikiWorkshopCitationIndexCodec,
        'workshop-citations',
        catalog.workshopCitations,
      )),
      workshopSearch: pinWorkshopSearch(catalog.workshopSearch),
    });
  }

  function loadCatalog(revision: WikiResourceRevision, reach: 'referenced'): Effect.Effect<PinnedWikiCatalog, unknown>;
  function loadCatalog(revision: WikiResourceRevision, reach: Reach): Effect.Effect<PinnedWikiCatalog | null, unknown>;
  function loadCatalog(revision: WikiResourceRevision, reach: Reach): Effect.Effect<PinnedWikiCatalog | null, unknown> {
    const key = wikiDatasetKeys.catalog(revision);
    return remember(catalogs, key, reach, () => readReached(key, reach).pipe(Effect.flatMap((text) => (
      text === null
        ? Effect.succeed(null)
        : Effect.map(decode(wikiCatalogCodec, key, text), (catalog) => pinCatalog(revision, catalog))
    ))));
  }

  const resolveCatalog = Effect.fn('data.resolve-wiki-catalog')(function* () {
    const key = wikiDatasetKeys.current;
    const pointer = yield* decode(wikiCurrentPointerCodec, key, yield* read(key, () => store.getPointer()));
    return yield* loadCatalog(pointer.catalog, 'referenced');
  });

  const catalog = () => shareInRequest(wikiDatasetKeys.current, () => runPromise(resolveCatalog()));
  return Object.freeze({
    catalog,
    dataset: (datasetId: string) => runPromise(Effect.gen(function* () {
      const pinned = yield* portStep(catalog);
      return yield* portStep(() => pinned.dataset(datasetId));
    })),
    catalogAt: (revision: WikiResourceRevision) => runPromise(loadCatalog(revision, 'requested')),
    datasetAt: (revision: WikiResourceRevision) => runPromise(loadManifest(revision, 'requested')),
    resourceAt(revision: WikiResourceRevision) {
      const key = wikiDatasetKeys.resource(revision);
      return shareInRequest(`requested:${key}`, () => runPromise(readReached(key, 'requested')));
    },
    searchArtifactAt: (revision: WikiResourceRevision, scope: string) => (
      runPromise(readImmutable(wikiDatasetKeys.search(revision, scope)))
    ),
  });
}
