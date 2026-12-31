import 'server-only';

import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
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
function readPointer(pointers: CatalogPointerNamespace): Effect.Effect<string | null, unknown> {
  const read = portStep(() => pointers.getByName(WIKI_CATALOG_POINTER_NAME).read());
  return read.pipe(Effect.catchIf(isRetryableDurableObjectError, () => read));
}

type WorkersEnvironment = Readonly<{
  WIKI_DATASETS?: WikiDatasetNamespace;
  WIKI_CATALOG_POINTER?: CatalogPointerNamespace;
}>;

let workersEnvironment: WorkersEnvironment | undefined;

function binding<Name extends keyof WorkersEnvironment>(
  name: Name,
  key: string,
): Effect.Effect<NonNullable<WorkersEnvironment[Name]>, unknown> {
  return Effect.gen(function* () {
    let environment = workersEnvironment;
    if (environment === undefined) {
      // Vinext executes its prerender server with Node's ESM loader. Keep the
      // Cloudflare-only scheme out of the eagerly loaded graph. Only the
      // imported environment is kept: a pending import belongs to the request
      // that started it, so later reads never wait on it.
      ({ env: environment } = yield* portStep(() => (
        import('cloudflare:workers') as Promise<Readonly<{ env: WorkersEnvironment }>>
      )).pipe(Effect.mapError((error) => new WikiDatasetUnavailableError('Wiki Datasets need the Workers runtime', {
        key, reason: 'store-unavailable', cause: error,
      }))));
      workersEnvironment = environment;
    }
    const value = environment[name];
    // A missing binding is never a reason to read the deployment's assets instead.
    if (value === undefined) {
      return yield* Effect.fail(new WikiDatasetUnavailableError(`This Worker has no ${name} binding`, { key, reason: 'store-unavailable' }));
    }
    return value as NonNullable<WorkersEnvironment[Name]>;
  }).pipe(Effect.withSpan('wiki.datasets.binding'));
}

const namespace = (key: string) => binding('WIKI_DATASETS', key);

type EntryBatch = { queued: Map<string, Deferred.Deferred<string | null, unknown>>; scheduled: boolean };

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

  /** Reads the batch's keys in bulk reads; each key's readers get its value, null, or its bulk read's failure. */
  function flush(batch: EntryBatch, from: WikiDatasetNamespace) {
    const reads = batch.queued;
    batch.queued = new Map();
    batch.scheduled = false;
    const keys = [...reads.keys()];
    const chunks: string[][] = [];
    for (let start = 0; start < keys.length; start += BULK_READ_MAX_KEYS) chunks.push(keys.slice(start, start + BULK_READ_MAX_KEYS));
    return Effect.forEach(chunks, (chunk) => Effect.map(
      Effect.exit(portStep(() => from.get(chunk, { type: 'text', cacheTtl }))),
      (exit) => {
        for (const key of chunk) {
          Deferred.doneUnsafe(reads.get(key)!, Exit.map(exit, (values) => values.get(key) ?? null));
        }
      },
    ), { concurrency: 'unbounded', discard: true });
  }

  return (from: WikiDatasetNamespace, key: string): Effect.Effect<string | null, unknown> => Effect.suspend(() => {
    const batch = requestState<EntryBatch>(owner, () => ({ queued: new Map(), scheduled: false }));
    if (batch === null) return portStep(() => from.get(key, { type: 'text', cacheTtl }));
    if (!batch.scheduled) {
      batch.scheduled = true;
      // A macrotask, so every read the render starts in this tick joins the
      // batch. The bulk reads are shared, so a reader that stops waiting does
      // not stop them for the others.
      fork(Effect.sleep(0).pipe(Effect.andThen(Effect.suspend(() => flush(batch, from)))));
    }
    let read = batch.queued.get(key);
    if (read === undefined) {
      read = Deferred.makeUnsafe<string | null, unknown>();
      batch.queued.set(key, read);
    }
    return Deferred.await(read);
  });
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
    getPointer: () => runPromise(Effect.gen(function* () {
      const key = wikiDatasetKeys.current;
      const pointers = yield* binding('WIKI_CATALOG_POINTER', key);
      return yield* readPointer(pointers).pipe(
        Effect.mapError((error) => new WikiDatasetUnavailableError('The catalog pointer cannot be read', {
          key, reason: 'unreadable', cause: error,
        })),
      );
    })),
    getReferenced: (key: string) => runPromise(Effect.gen(function* () {
      const from = yield* namespace(key);
      return yield* key.startsWith(BULK_READ_KEY_PREFIX)
        ? readEntry(from, key)
        : portStep(() => from.get(key, { type: 'text', cacheTtl: REFERENCED_CACHE_TTL_SECONDS }));
    })),
    getRequested: (key: string) => runPromise(Effect.gen(function* () {
      const from = yield* namespace(key);
      return yield* portStep(() => from.get(key, { type: 'text', cacheTtl: REQUESTED_CACHE_TTL_SECONDS }));
    })),
  });
}
