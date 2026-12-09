import 'server-only';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import {
  WikiDatasetUnavailableError,
  type WikiDatasetReadStore,
} from '@daoyuan/data/dataset-reader';

/**
 * Immutable keys are content-derived, so a cached value is never wrong. KV
 * caches a missing key for the same time as a value, so this is also how long
 * one location can keep answering "missing" for a key written after it asked.
 * A key reached through a published reference was written before that
 * reference, so no location asked for it earlier.
 */
const REFERENCED_CACHE_TTL_SECONDS = 3_600;
/**
 * A key named by a request URL may not exist, so a URL must not be able to
 * pin a cached miss for an hour; this is KV's default `cacheTtl`.
 */
const REQUESTED_CACHE_TTL_SECONDS = 60;
/** KV's bulk read limit: up to 100 keys in one operation. */
const BULK_READ_MAX_KEYS = 100;
/**
 * Entry documents are small and a render needs many of them, so the entry
 * reads a request starts in the same tick share bulk reads. Other keys, such
 * as multi-megabyte search artifacts, stay single reads.
 */
const BULK_READ_KEY_PREFIX = wikiDatasetKeys.entryPrefix;

type TextReadOptions = Readonly<{ type: 'text'; cacheTtl?: number }>;

type WikiDatasetNamespace = Readonly<{
  get(key: string, options: TextReadOptions): Promise<string | null>;
  get(keys: string[], options: TextReadOptions): Promise<Map<string, string | null>>;
}>;

/** The name of the catalog pointer Durable Object's one instance. */
export const WIKI_CATALOG_POINTER_NAME = 'wiki:current';

type CatalogPointerNamespace = Readonly<{
  getByName(name: string): Readonly<{ read(): Promise<string | null> }>;
}>;

/**
 * Whether the runtime marks a Durable Object call's error as one a new stub
 * may not meet again, such as a lost connection. An overloaded object is
 * never retried: another call only adds to its load.
 */
function isRetryableDurableObjectError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { retryable, overloaded } = error as { retryable?: unknown; overloaded?: unknown };
  return retryable === true && overloaded !== true;
}

/**
 * Reads the pointer, once more through a new stub when the runtime marks the
 * first failure retryable. A broken stub stays broken, so the retry cannot
 * reuse it; a second failure is the reader's retryable 503.
 */
async function readPointer(pointers: CatalogPointerNamespace): Promise<string | null> {
  try {
    return await pointers.getByName(WIKI_CATALOG_POINTER_NAME).read();
  } catch (error) {
    if (!isRetryableDurableObjectError(error)) throw error;
    return pointers.getByName(WIKI_CATALOG_POINTER_NAME).read();
  }
}

type WorkersEnvironment = Readonly<{
  WIKI_DATASETS?: WikiDatasetNamespace;
  WIKI_CATALOG_POINTER?: CatalogPointerNamespace;
}>;

let workersEnvironment: WorkersEnvironment | undefined;

async function binding<Name extends keyof WorkersEnvironment>(
  name: Name,
  key: string,
): Promise<NonNullable<WorkersEnvironment[Name]>> {
  let environment = workersEnvironment;
  if (environment === undefined) {
    try {
      // Vinext executes its prerender server with Node's ESM loader. Keep the
      // Cloudflare-only scheme out of the eagerly loaded graph. Only the
      // imported environment is kept: a pending import belongs to the request
      // that started it, so later reads never wait on it.
      ({ env: environment } = await (import('cloudflare:workers') as Promise<Readonly<{ env: WorkersEnvironment }>>));
    } catch (error) {
      throw new WikiDatasetUnavailableError('Wiki Datasets need the Workers runtime', { key, cause: error });
    }
    workersEnvironment = environment;
  }
  const value = environment[name];
  // A missing binding is never a reason to read the deployment's assets instead.
  if (value === undefined) {
    throw new WikiDatasetUnavailableError(`This Worker has no ${name} binding`, { key });
  }
  return value;
}

const namespace = (key: string) => binding('WIKI_DATASETS', key);

type PendingRead = Readonly<{
  resolve(value: string | null): void;
  reject(error: unknown): void;
}>;

type EntryBatch = { queued: Map<string, PendingRead[]>; scheduled: boolean };

/** State the store keeps for the active request; null outside a request. */
export type WikiDatasetRequestState = <T>(owner: object, create: () => T) => T | null;

/**
 * Coalesces the entry reads one request starts in one tick into bulk reads
 * of at most 100 keys. Each key keeps its own result: a value, null when KV
 * holds none, or the failure of the bulk read that carried it. A batch
 * belongs to one request, because the runtime ties a read to the request
 * that started it; outside a request every key is a single read.
 */
function createEntryReader(requestState: WikiDatasetRequestState, cacheTtl: number) {
  const owner = {};

  function flush(batch: EntryBatch, from: WikiDatasetNamespace) {
    const reads = batch.queued;
    batch.queued = new Map();
    batch.scheduled = false;
    const keys = [...reads.keys()];
    for (let start = 0; start < keys.length; start += BULK_READ_MAX_KEYS) {
      const chunk = keys.slice(start, start + BULK_READ_MAX_KEYS);
      void Promise.resolve().then(() => from.get(chunk, { type: 'text', cacheTtl })).then((values) => {
        for (const key of chunk) {
          for (const read of reads.get(key)!) read.resolve(values.get(key) ?? null);
        }
      }, (error: unknown) => {
        for (const key of chunk) {
          for (const read of reads.get(key)!) read.reject(error);
        }
      });
    }
  }

  return (from: WikiDatasetNamespace, key: string): Promise<string | null> => {
    const batch = requestState<EntryBatch>(owner, () => ({ queued: new Map(), scheduled: false }));
    if (batch === null) return from.get(key, { type: 'text', cacheTtl });
    return new Promise((resolve, reject) => {
      if (!batch.scheduled) {
        batch.scheduled = true;
        // A macrotask, so every read the render starts in this tick joins the batch.
        setTimeout(() => flush(batch, from), 0);
      }
      const waiting = batch.queued.get(key);
      if (waiting === undefined) batch.queued.set(key, [{ resolve, reject }]);
      else waiting.push({ resolve, reject });
    });
  };
}

/** Reads the catalog pointer and the `WIKI_DATASETS` namespace of the running Worker. */
export function createWikiDatasetReadStore(
  options: Readonly<{ requestState: WikiDatasetRequestState }>,
): WikiDatasetReadStore {
  const readEntry = createEntryReader(options.requestState, REFERENCED_CACHE_TTL_SECONDS);
  return Object.freeze({
    // The catalog pointer Durable Object answers the pointer strongly
    // consistently, so a render never reads a catalog older than the last
    // advance and the page refresh that follows it.
    async getPointer() {
      const key = wikiDatasetKeys.current;
      const pointers = await binding('WIKI_CATALOG_POINTER', key);
      try {
        return await readPointer(pointers);
      } catch (error) {
        throw new WikiDatasetUnavailableError('The catalog pointer cannot be read', { key, cause: error });
      }
    },
    async getReferenced(key: string) {
      const from = await namespace(key);
      return key.startsWith(BULK_READ_KEY_PREFIX)
        ? readEntry(from, key)
        : from.get(key, { type: 'text', cacheTtl: REFERENCED_CACHE_TTL_SECONDS });
    },
    async getRequested(key: string) {
      return (await namespace(key)).get(key, { type: 'text', cacheTtl: REQUESTED_CACHE_TTL_SECONDS });
    },
  });
}
