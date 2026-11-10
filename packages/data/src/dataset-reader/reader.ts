import 'server-only';

import {
  wikiCatalogCodec,
  wikiCurrentPointerCodec,
  wikiDatasetKeys,
  wikiDatasetManifestCodec,
  wikiEntryDocumentCodec,
  type WikiCatalogDataset,
  type WikiDatasetEntrySummary,
  type WikiDatasetId,
  type WikiDatasetManifest,
  type WikiDatasetSearchReference,
  type WikiEntryDocument,
  type WikiEntryKind,
  type WikiResourceRevision,
} from '@daoyuan/content/wiki-dataset';

/**
 * Reads published Wiki Datasets: `wiki:current` names a catalog, the catalog
 * names one manifest per Dataset, and a manifest names its entry documents,
 * resources and search artifacts. See "KV consistency and ISR" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 *
 * The pointer decides what is current on every resolution; the caller's pin
 * may reuse one resolution for a whole render. A browser resource URL may
 * instead name a catalog or manifest revision directly. Only values reached
 * through an immutable, content-derived revision are memoized, in small
 * bounded maps, so no cache can outlive the pointer that selected it.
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
   * may never have existed, so a store caches its absence only briefly.
   */
  getRequested(key: string): Promise<string | null>;
}>;

/**
 * Memoizes one pointer resolution for the caller's current render. Without
 * a pin every read resolves the pointer again.
 */
export type WikiDatasetPin = <T>(resolve: () => Promise<T>) => Promise<T>;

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
  /** The entry document, or null when the manifest has no entry of that ID and kind. */
  entry(id: string, kind: WikiEntryKind): Promise<WikiEntryDocument | null>;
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
}>;

export type WikiDatasetReaderOptions = Readonly<{
  store: WikiDatasetReadStore;
  pin?: WikiDatasetPin;
}>;

/** How a value was reached: through a published reference, or named by a request URL. */
type Reach = 'referenced' | 'requested';

const CATALOG_CACHE_SIZE = 4;
const MANIFEST_CACHE_SIZE = 16;
const RESOURCE_CACHE_SIZE = 32;

/**
 * A least-recently-used map of pending loads. A rejected load is forgotten,
 * and so is a load that found no value, which a later read may find.
 */
function createBoundedCache<Value>(capacity: number) {
  const values = new Map<string, Promise<Value | null>>();
  return Object.freeze({
    get<Loaded extends Value | null>(key: string, load: () => Promise<Loaded>): Promise<Loaded> {
      const cached = values.get(key);
      if (cached !== undefined) {
        values.delete(key);
        values.set(key, cached);
        return cached as Promise<Loaded>;
      }
      const pending = load();
      values.set(key, pending);
      for (const oldest of values.keys()) {
        if (values.size <= capacity) break;
        values.delete(oldest);
      }
      const forget = () => {
        if (values.get(key) === pending) values.delete(key);
      };
      pending.then((value) => {
        if (value === null) forget();
      }, forget);
      return pending;
    },
  });
}

type EnvelopeCodec<Data> = Readonly<{
  safeDecodeJson(raw: string): { success: true; data: { data: Data } } | { success: false; error: unknown };
}>;

const resolveEveryTime: WikiDatasetPin = (resolve) => resolve();

export function createWikiDatasetReader(options: WikiDatasetReaderOptions): WikiDatasetReader {
  const { store } = options;
  const pin = options.pin ?? resolveEveryTime;
  const catalogs = createBoundedCache<PinnedWikiCatalog>(CATALOG_CACHE_SIZE);
  const datasets = createBoundedCache<PinnedWikiDataset>(MANIFEST_CACHE_SIZE);
  const resources = createBoundedCache<Readonly<{ decode: (text: string) => unknown; value: unknown }>>(
    RESOURCE_CACHE_SIZE,
  );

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

  function pinDataset(revision: WikiResourceRevision, manifest: WikiDatasetManifest): PinnedWikiDataset {
    const manifestKey = wikiDatasetKeys.dataset(revision);
    const entries = new Map<string, WikiDatasetEntrySummary>(
      manifest.entries.map((entry) => [`${entry.kind}:${entry.id}`, entry]),
    );
    const named = new Map(manifest.resources.map(({ name, resource }) => [name, resource]));
    const search = new Map(manifest.search.map((reference) => [
      `${reference.scope}:${reference.kind}`,
      reference,
    ]));

    function resourceKey(name: string): string | null {
      const resource = named.get(name);
      return resource === undefined ? null : wikiDatasetKeys.resource(resource);
    }

    return Object.freeze({
      datasetId: manifest.datasetId,
      manifestRevision: revision,
      async entry(id: string, kind: WikiEntryKind): Promise<WikiEntryDocument | null> {
        const summary = entries.get(`${kind}:${id}`);
        if (summary === undefined) return null;
        const key = wikiDatasetKeys.entry(summary.document);
        const document = decode(wikiEntryDocumentCodec, key, await readImmutable(key));
        if (document.id !== id || document.kind !== kind) {
          throw new WikiDatasetUnavailableError(
            `${key} is not the ${kind} entry ${id} that ${manifestKey} references`,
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
        const cached = await resources.get(`${name}:${key}`, async () => {
          const text = await readImmutable(key);
          try {
            return { decode: decodeText, value: decodeText(text) };
          } catch (error) {
            throw new WikiDatasetUnavailableError(`Unusable ${name} resource ${key}`, { key, cause: error });
          }
        });
        if (cached.decode === decodeText) return cached.value as T;
        try {
          return decodeText(await readImmutable(key));
        } catch (error) {
          if (error instanceof WikiDatasetUnavailableError) throw error;
          throw new WikiDatasetUnavailableError(`Unusable ${name} resource ${key}`, { key, cause: error });
        }
      },
      async search(scope: string, kind: WikiDatasetSearchReference['kind']): Promise<string | null> {
        const reference = search.get(`${scope}:${kind}`);
        return reference === undefined
          ? null
          : readImmutable(wikiDatasetKeys.search(reference.resource, reference.scope));
      },
    });
  }

  function loadManifest(revision: WikiResourceRevision, reach: 'referenced'): Promise<PinnedWikiDataset>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiDataset | null>;
  function loadManifest(revision: WikiResourceRevision, reach: Reach): Promise<PinnedWikiDataset | null> {
    return datasets.get(revision, async () => {
      const key = wikiDatasetKeys.dataset(revision);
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
    return catalogs.get(revision, async () => {
      const key = wikiDatasetKeys.catalog(revision);
      const text = await readReached(key, reach);
      if (text === null) return null;
      const catalog = decode(wikiCatalogCodec, key, text);
      const listed = new Map(catalog.datasets.map((dataset) => [dataset.datasetId, dataset]));
      return Object.freeze({
        revision,
        fingerprint: catalog.fingerprint,
        datasets: catalog.datasets,
        async dataset(datasetId: string): Promise<PinnedWikiDataset | null> {
          const dataset = listed.get(datasetId);
          return dataset === undefined ? null : loadDataset(dataset);
        },
      });
    });
  }

  async function resolveCatalog(): Promise<PinnedWikiCatalog> {
    const key = wikiDatasetKeys.current;
    const pointer = decode(wikiCurrentPointerCodec, key, await read(key, () => store.getPointer()));
    return loadCatalog(pointer.catalog, 'referenced');
  }

  const catalog = () => pin(resolveCatalog);
  return Object.freeze({
    catalog,
    async dataset(datasetId: string): Promise<PinnedWikiDataset | null> {
      return (await catalog()).dataset(datasetId);
    },
    catalogAt: (revision: WikiResourceRevision) => loadCatalog(revision, 'requested'),
    datasetAt: (revision: WikiResourceRevision) => loadManifest(revision, 'requested'),
  });
}
