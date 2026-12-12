import 'server-only';

import * as Effect from 'effect/Effect';

import { liveRunner, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runServerEffect } from '@daoyuan/monitoring/effect';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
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

async function readBoundedResponseBytes(
  response: Response,
  maximumByteLength: number,
  signal: AbortSignal,
  expectedByteLength?: number,
): Promise<Uint8Array> {
  if (!response.ok || response.body === null) {
    // A provider-controlled cancellation algorithm must not extend the total
    // immutable-object deadline, including for non-success responses.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- cleanup cannot replace the unavailable-object failure thrown below
    void response.body?.cancel().catch(() => undefined);
    throw Object.assign(new TypeError('Registry object unavailable'), {
      code: 'WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE' as const,
      status: response.status,
    });
  }

  const reader = response.body.getReader();
  try {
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
      throw Object.assign(new TypeError('Registry object length mismatch'), {
        code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
      });
    }

    const chunks: Uint8Array[] = [];
    let byteLength = 0;
    while (true) {
      const { done, value } = await settleWithinRegistryObjectDeadline(
        reader.read(),
        signal,
      );
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maximumByteLength) {
        throw Object.assign(new TypeError('Registry object exceeds its byte budget'), {
          code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
        });
      }
      chunks.push(Uint8Array.from(value));
    }
    if (expectedByteLength !== undefined && byteLength !== expectedByteLength) {
      throw Object.assign(new TypeError('Registry object length mismatch'), {
        code: 'WORKSHOP_REGISTRY_OBJECT_INVALID' as const,
      });
    }
    const bytes = new Uint8Array(byteLength);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return bytes;
  } catch (error) {
    // Cancellation is cleanup, not part of the caller's response deadline.
    // A hostile or broken stream is allowed to stall its cancel algorithm, so
    // invoke it eagerly without letting that provider-controlled Promise keep
    // the Registry read open past the total object deadline.
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- the read's own failure is rethrown below; a failed cancel adds nothing to it
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function registryObjectDeadlineExceeded(): TypeError & { code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' } {
  return Object.assign(new TypeError('Registry object deadline exceeded'), {
    code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' as const,
  });
}

function settleWithinRegistryObjectDeadline<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  if (signal.aborted) {
    return Promise.reject(registryObjectDeadlineExceeded());
  }
  return new Promise<Value>((resolve, reject) => {
    const abort = () => {
      reject(registryObjectDeadlineExceeded());
    };
    signal.addEventListener('abort', abort, { once: true });
    void operation.then(
      (value) => {
        signal.removeEventListener('abort', abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', abort);
        reject(error instanceof Error
          ? error
          : Object.assign(new TypeError('Registry object unavailable'), {
            code: 'WORKSHOP_REGISTRY_OBJECT_UNAVAILABLE' as const,
          }));
      },
    );
  });
}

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
  { fetchImplementation, timeoutMilliseconds, runner }: RegistryObjectRead,
  url: string,
  cache: 'force-cache' | 'no-store',
  maximumByteLength: number,
  expectedByteLength?: number,
): Promise<Uint8Array> {
  return runServerEffect(Effect.tryPromise({
    try: async (signal) => readBoundedResponseBytes(
      await settleWithinRegistryObjectDeadline(fetchImplementation(url, { cache, signal }), signal),
      maximumByteLength,
      signal,
      expectedByteLength,
    ),
    catch: (cause) => cause,
  }).pipe(
    Effect.timeoutOrElse({
      duration: timeoutMilliseconds,
      orElse: () => Effect.fail(registryObjectDeadlineExceeded()),
    }),
    Effect.withSpan('registry.read-object'),
  ), { runner });
}

function createCurrentPointerReader(
  openStore: () => WorkshopBlobReadStorePort<'private'>,
): MaterializedRegistryCurrentPointerReader {
  let store: WorkshopBlobReadStorePort<'private'> | undefined;
  return async () => {
    store ??= openStore();
    const pointer = await store.get(
      buildRegistryCurrentBlobPathname(),
      { bodyTimeoutMs: REGISTRY_CURRENT_BODY_TIMEOUT_MILLISECONDS },
    );
    if (pointer === null) {
      throw Object.assign(new TypeError('Registry current pointer unavailable'), {
        code: 'WORKSHOP_REGISTRY_CURRENT_UNAVAILABLE' as const,
      });
    }
    // The provider get settles before its body streams; a separate stage
    // distinguishes a failed request from a failed body read.
    return runFailurePhase('registry_current_body_read', () => (
      readWorkshopBlobWithinLimit(
        pointer,
        REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
      )
    ));
  };
}

function createRegistryByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedRegistryByteFetcher {
  return async (url, options) => {
    const pathname = url.startsWith(contentBaseUrl)
      ? url.slice(contentBaseUrl.length)
      : null;
    if (
      pathname === null
      || !registryIndexPathnameSchemaV1.safeParse(pathname).success
      || url !== `${contentBaseUrl}${pathname}`
    ) {
      throw new TypeError('Registry object URL is invalid');
    }
    return fetchBoundedRegistryObject(
      objectRead,
      url,
      options.cache,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
    );
  };
}

function createReleaseDocumentByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedReleaseDocumentByteFetcher {
  return async (url, options) => {
    const pathname = url.startsWith(contentBaseUrl)
      ? url.slice(contentBaseUrl.length)
      : null;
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
    return fetchBoundedRegistryObject(
      objectRead,
      url,
      options.cache,
      options.expectedByteLength,
      options.expectedByteLength,
    );
  };
}

function createOpeningDirectoryByteFetcher(
  objectRead: RegistryObjectRead,
  contentBaseUrl: string,
): MaterializedOpeningDirectoryByteFetcher {
  return async (url, options) => {
    const pathname = url.startsWith(contentBaseUrl) ? url.slice(contentBaseUrl.length) : null;
    if (pathname === null || !registryOpeningDirectoryPathnameSchemaV1.safeParse(pathname).success
      || url !== `${contentBaseUrl}${pathname}`
      || !Number.isSafeInteger(options.expectedByteLength)
      || options.expectedByteLength <= 0
      || options.expectedByteLength > OPENING_DIRECTORY_MAX_CANONICAL_BYTES) {
      throw new TypeError('Opening directory URL is invalid');
    }
    return fetchBoundedRegistryObject(objectRead, url, options.cache,
      options.expectedByteLength, options.expectedByteLength);
  };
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
    readCurrentPointer: createCurrentPointerReader(options.currentPointerStore),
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
    fetchOpeningDirectoryBytes: createOpeningDirectoryByteFetcher(objectRead, contentBaseUrl),
    fetchReleaseDocumentBytes: createReleaseDocumentByteFetcher(objectRead, contentBaseUrl),
  });
}
