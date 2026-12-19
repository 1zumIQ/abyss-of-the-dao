import 'server-only';

import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runServerEffect, withFailurePhase } from '@daoyuan/monitoring/effect';
import {
  OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  registryOpeningDirectoryPathnameSchemaV1,
  registryReleaseDocumentPathnameSchemaV1,
  type RegistryTrustDomain,
} from '@daoyuan/domain/registry/snapshot';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  registryContentBaseUrlSchema,
  registryIndexPathnameSchemaV1,
} from '@daoyuan/domain/registry/authority';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import {
  buildRegistryCurrentBlobPathname,
  readWorkshopBlobWithinLimit,
  type WorkshopBlobReadStorePort,
} from '@daoyuan/blob/workshop';

import {
  type MaterializedReleaseDocumentByteFetcher,
} from './release-document';
import {
  createMaterializedRegistryReader,
  type AuthenticatedRegistryCurrent,
  type MaterializedRegistryByteFetcher,
  type MaterializedRegistryCurrentPointerReader,
  type MaterializedRegistryReader,
  type MaterializedRegistryBuiltInTrustRoot,
  type MaterializedRegistryReaderOptions,
  type MaterializedReleaseDocumentEvidence,
} from './registry-reader';

import type { MaterializedOpeningDirectoryByteFetcher } from './opening-directory';

const REGISTRY_CURRENT_BODY_TIMEOUT_MILLISECONDS = 30_000;
const REGISTRY_IMMUTABLE_OBJECT_TIMEOUT_MILLISECONDS = 30_000;

export type WorkshopMaterializedRegistryFetch = (
  input: string,
  init: Readonly<{
    cache: 'force-cache' | 'no-store';
    signal: AbortSignal;
  }>,
) => Promise<Response>;

export type WorkshopMaterializedRegistryRuntime = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  readCurrent(): Promise<AuthenticatedRegistryCurrent>;
  fetchReleaseDocumentBytes: MaterializedReleaseDocumentByteFetcher;
  /** ReleaseDocuments verified under the snapshots `loadSnapshot` keeps. */
  releaseDocuments: MaterializedReleaseDocumentEvidence;
  fetchOpeningDirectoryBytes: MaterializedOpeningDirectoryByteFetcher;
}>;

/**
 * The deployment's trust root and public content origin, resolved by its App
 * before any Registry bytes are accepted.
 */
export type WorkshopMaterializedRegistryConfiguration = Readonly<{
  trustDomain: RegistryTrustDomain;
  publicOrigin: string;
  keys: MaterializedRegistryBuiltInTrustRoot['keys'];
}>;

type WorkshopMaterializedRegistryRuntimeOptions = Readonly<{
  configuration: WorkshopMaterializedRegistryConfiguration;
  fetch: WorkshopMaterializedRegistryFetch;
  /** Opened on the first current-pointer read, so immutable-only reads never compose it. */
  currentPointerStore: () => WorkshopBlobReadStorePort<'private'>;
  verifiedSnapshotCache?: MaterializedRegistryReaderOptions['verifiedSnapshotCache'];
  immutableObjectTimeoutMs?: number;
  /** Runs object deadlines and cold-read leases; tests pass a runner with a virtual clock. */
  runner?: EffectRunner;
}>;

function parseContentLength(response: Response): number | null {
  const raw = response.headers.get('content-length');
  if (raw === null) return null;
  if (!/^(?:0|[1-9][0-9]*)$/u.test(raw)) {
    throw Object.assign(new TypeError('Invalid content length'), {
      code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
    });
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw Object.assign(new TypeError('Invalid content length'), {
      code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
    });
  }
  return value;
}

function registryObjectUnavailable(status?: number): TypeError & { code: 'WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE' } {
  return Object.assign(new TypeError('Registry object unavailable'), {
    code: 'WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE' as const,
    ...(status === undefined ? {} : { status }),
  });
}

function registryObjectInvalid(message: string): TypeError & { code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' } {
  return Object.assign(new TypeError(message), {
    code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
  });
}

function registryObjectDeadlineExceeded(): TypeError & { code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' } {
  return Object.assign(new TypeError('Registry object deadline exceeded'), {
    code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' as const,
  });
}

/** A provider Promise of the object exchange; a rejection that is not an `Error` reads as the object unavailable. */
function providerStep<Value>(step: (signal: AbortSignal) => Promise<Value>): Effect.Effect<Value, unknown> {
  return Effect.tryPromise({
    try: step,
    catch: (cause) => (cause instanceof Error ? cause : registryObjectUnavailable()),
  });
}

/**
 * Starts a provider-controlled cancel algorithm without waiting for it: a
 * hostile or broken stream may stall it, and it must not extend the object
 * deadline.
 */
function cancelEagerly(cancel: () => Promise<void>): Effect.Effect<void> {
  // A failed cancel adds nothing to the read's own outcome.
  return Effect.forkDetach(Effect.ignore(Effect.tryPromise(cancel)), { startImmediately: true }).pipe(Effect.asVoid);
}

const readChunks = Effect.fn('registry.read-object.chunks')(function* (
  reader: ReadableStreamDefaultReader<Uint8Array>,
  maximumByteLength: number,
  expectedByteLength: number | undefined,
): Effect.fn.Return<Uint8Array, unknown> {
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = yield* providerStep(() => reader.read());
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maximumByteLength) {
      return yield* Effect.fail(registryObjectInvalid('Registry object exceeds its byte budget'));
    }
    chunks.push(Uint8Array.from(value));
  }
  if (expectedByteLength !== undefined && byteLength !== expectedByteLength) {
    return yield* Effect.fail(registryObjectInvalid('Registry object length mismatch'));
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
});

/**
 * Reads a response body within the byte budget. On any failure or
 * interruption the body is cancelled eagerly and the reader released.
 */
const readBoundedResponseBytes = Effect.fn('registry.read-object.body')(function* (
  response: Response,
  maximumByteLength: number,
  expectedByteLength?: number,
): Effect.fn.Return<Uint8Array, unknown> {
  const body = response.body;
  if (!response.ok || body === null) {
    // A provider-controlled cancellation algorithm must not extend the total
    // immutable-object deadline, including for non-success responses.
    if (body !== null) yield* cancelEagerly(() => body.cancel());
    return yield* Effect.fail(registryObjectUnavailable(response.status));
  }
  return yield* Effect.acquireUseRelease(
    Effect.sync(() => body.getReader()),
    (reader) => Effect.suspend(() => {
      const contentLength = parseContentLength(response);
      const contentEncoding = response.headers.get('content-encoding');
      const contentLengthDescribesDecodedBody = contentEncoding === null
        || contentEncoding === 'identity';
      if (
        contentLength !== null
        && (
          contentLength > maximumByteLength
          || (
            expectedByteLength !== undefined
            && contentLengthDescribesDecodedBody
            && contentLength !== expectedByteLength
          )
        )
      ) {
        return Effect.fail(registryObjectInvalid('Registry object length mismatch'));
      }
      return readChunks(reader, maximumByteLength, expectedByteLength);
    }).pipe(Effect.catchDefect(Effect.fail)),
    // Cancellation is cleanup, not part of the caller's response deadline.
    (reader, exit) => (Exit.isSuccess(exit) ? Effect.void : cancelEagerly(() => reader.cancel())).pipe(
      Effect.andThen(Effect.sync(() => { reader.releaseLock(); })),
    ),
  );
});

function resolveImmutableObjectTimeoutMilliseconds(input: number | undefined): number {
  const value = input ?? REGISTRY_IMMUTABLE_OBJECT_TIMEOUT_MILLISECONDS;
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new TypeError('Registry immutable object timeout is invalid');
  }
  return value;
}

type RegistryObjectRead = Readonly<{
  fetchImplementation: WorkshopMaterializedRegistryFetch;
  timeoutMilliseconds: number;
  runner: EffectRunner;
}>;

/**
 * Fetches one immutable object and reads its body within one deadline. The
 * deadline interrupts the exchange, which aborts the request and its body, and
 * the read rejects as the object timing out; any other failure rejects as raised.
 */
function fetchBoundedRegistryObject(
  { fetchImplementation, timeoutMilliseconds }: RegistryObjectRead,
  url: string,
  cache: 'force-cache' | 'no-store',
  maximumByteLength: number,
  expectedByteLength?: number,
): Effect.Effect<Uint8Array, unknown> {
  return Effect.suspend(() => {
    // One request signal covers the exchange: the deadline aborts the request and its body.
    const request = new AbortController();
    return providerStep(() => fetchImplementation(url, { cache, signal: request.signal })).pipe(
      Effect.flatMap((response) => readBoundedResponseBytes(response, maximumByteLength, expectedByteLength)),
      Effect.onInterrupt(() => Effect.sync(() => { request.abort(); })),
    );
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMilliseconds,
      orElse: () => Effect.fail(registryObjectDeadlineExceeded()),
    }),
    Effect.withSpan('registry.read-object'),
  );
}

function createCurrentPointerReader(
  openStore: () => WorkshopBlobReadStorePort<'private'>,
  runner: EffectRunner,
): MaterializedRegistryCurrentPointerReader {
  let store: WorkshopBlobReadStorePort<'private'> | undefined;
  const read = Effect.fn('registry.read-current-pointer')(function* () {
    store ??= openStore();
    const opened = store;
    const pointer = yield* Effect.tryPromise({
      try: () => opened.get(
        buildRegistryCurrentBlobPathname(),
        { bodyTimeoutMs: REGISTRY_CURRENT_BODY_TIMEOUT_MILLISECONDS },
      ),
      catch: (cause) => cause,
    });
    if (pointer === null) {
      return yield* Effect.fail(Object.assign(new TypeError('Registry current pointer unavailable'), {
        code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE' as const,
      }));
    }
    // The provider get settles before its body streams; a separate stage
    // distinguishes a failed request from a failed body read.
    return yield* Effect.tryPromise({
      try: () => readWorkshopBlobWithinLimit(pointer, REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES),
      catch: (cause) => cause,
    }).pipe(withFailurePhase('registry_current_body_read'));
  }, Effect.catchDefect(Effect.fail));
  return () => runServerEffect(read(), { runner });
}

/**
 * Validates an immutable object URL against the content origin and its
 * pathname schema, then reads it within the object deadline.
 */
function immutableObjectFetch(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
  validate: (pathname: string | null, url: string) => void,
  url: string,
  cache: 'force-cache' | 'no-store',
  maximumByteLength: number,
  expectedByteLength?: number,
): Promise<Uint8Array> {
  return runServerEffect(Effect.suspend(() => {
    const pathname = url.startsWith(contentBaseUrl)
      ? url.slice(contentBaseUrl.length)
      : null;
    validate(pathname, url);
    return fetchBoundedRegistryObject(objectRead, url, cache, maximumByteLength, expectedByteLength);
  }).pipe(Effect.catchDefect(Effect.fail)), { runner: objectRead.runner });
}

function createRegistryByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedRegistryByteFetcher {
  return (url, options) => immutableObjectFetch(objectRead, contentBaseUrl, (pathname) => {
    if (
      pathname === null
      || !registryIndexPathnameSchemaV1.safeParse(pathname).success
      || url !== `${contentBaseUrl}${pathname}`
    ) {
      throw new TypeError('Registry object URL is invalid');
    }
  }, url, options.cache, REGISTRY_INDEX_MAX_CANONICAL_BYTES);
}

function createReleaseDocumentByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedReleaseDocumentByteFetcher {
  return (url, options) => immutableObjectFetch(objectRead, contentBaseUrl, (pathname) => {
    if (
      pathname === null
      || !registryReleaseDocumentPathnameSchemaV1.safeParse(pathname).success
      || url !== `${contentBaseUrl}${pathname}`
      || !Number.isSafeInteger(options.expectedByteLength)
      || options.expectedByteLength <= 0
      || options.expectedByteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
    ) {
      throw new TypeError('ReleaseDocument URL is invalid');
    }
  }, url, options.cache, options.expectedByteLength, options.expectedByteLength);
}

function createOpeningDirectoryByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedOpeningDirectoryByteFetcher {
  return (url, options) => immutableObjectFetch(objectRead, contentBaseUrl, (pathname) => {
    if (pathname === null || !registryOpeningDirectoryPathnameSchemaV1.safeParse(pathname).success
      || url !== `${contentBaseUrl}${pathname}`
      || !Number.isSafeInteger(options.expectedByteLength)
      || options.expectedByteLength <= 0
      || options.expectedByteLength > OPENING_DIRECTORY_MAX_CANONICAL_BYTES) {
      throw new TypeError('Opening directory URL is invalid');
    }
  }, url, options.cache, options.expectedByteLength, options.expectedByteLength);
}

/**
 * Composes the public SSR reader without a database or legacy Registry service.
 * The mutable pointer is read through its narrow private Blob capability;
 * immutable content stays on authenticated public URLs derived from that pointer.
 * All trust material is fixed before any Registry bytes are accepted.
 */
export function createWorkshopMaterializedRegistryRuntime(
  options: WorkshopMaterializedRegistryRuntimeOptions,
): WorkshopMaterializedRegistryRuntime {
  const { configuration: publication, fetch: fetchImplementation } = options;
  if (typeof fetchImplementation !== 'function') {
    throw new TypeError('Workshop materialized Registry fetch is unavailable');
  }
  const immutableObjectTimeoutMilliseconds =
    resolveImmutableObjectTimeoutMilliseconds(options.immutableObjectTimeoutMs);
  const contentBaseUrl = registryContentBaseUrlSchema.parse(
    `${publication.publicOrigin}/`,
  );
  const runner = options.runner ?? liveRunner;
  const objectRead: RegistryObjectRead = {
    fetchImplementation,
    timeoutMilliseconds: immutableObjectTimeoutMilliseconds,
    runner,
  };
  const loadSnapshot = createMaterializedRegistryReader({
    readCurrentPointer: createCurrentPointerReader(options.currentPointerStore, runner),
    fetchImmutableBytes: createRegistryByteFetcher(objectRead, contentBaseUrl),
    builtInTrustRoot: {
      trustDomain: publication.trustDomain,
      contentBaseUrl,
      keys: publication.keys,
    },
    verifiedSnapshotCache: options.verifiedSnapshotCache,
    runner,
  });
  return Object.freeze({
    loadSnapshot,
    readCurrent: loadSnapshot.readCurrent,
    releaseDocuments: loadSnapshot.releaseDocuments,
    fetchOpeningDirectoryBytes: createOpeningDirectoryByteFetcher(objectRead, contentBaseUrl),
    fetchReleaseDocumentBytes: createReleaseDocumentByteFetcher(objectRead, contentBaseUrl),
  });
}
