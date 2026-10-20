import 'server-only';

import { Buffer } from 'node:buffer';

import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { cache } from 'react';

import {
  readDymodPublicKeyRegistry,
} from '@/modules/dymod/server/public-key-registry';
import {
  OPENING_DIRECTORY_MAX_CANONICAL_BYTES,
  registryOpeningDirectoryPathnameSchemaV1,
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  registryContentBaseUrlSchema,
  registryIndexPathnameSchemaV1,
  registryReleaseDocumentPathnameSchemaV1,
  type RegistryTrustDomain,
} from '@/modules/registry/domain/snapshot-common';
import {
  buildRegistryCurrentBlobPathname,
  readWorkshopBlobWithinLimit,
  type WorkshopBlobReadStorePort,
} from '@/platform/blob';
import type { WorkshopRegistryFetch } from '@/platform/providers';
import {
  createWorkshopBlobReadPlatform,
} from '#workshop/provider/blob-read';
import {
  fetchWorkshopRegistryObject,
} from '#workshop/provider/registry-fetch';
import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  resolveWorkshopRuntimeEnvironment,
} from '#workshop/provider/runtime-environment';

import {
  type MaterializedReleaseDocumentByteFetcher,
} from './materialized-release-document';
import {
  createMaterializedRegistryReader,
  type MaterializedRegistryByteFetcher,
  type MaterializedRegistryCurrentPointerReader,
  type MaterializedRegistryReader,
  type MaterializedRegistryReaderOptions,
  type MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

import type { MaterializedOpeningDirectoryByteFetcher } from './materialized-opening-directory';

const REGISTRY_CURRENT_BODY_TIMEOUT_MILLISECONDS = 30_000;
const REGISTRY_IMMUTABLE_OBJECT_TIMEOUT_MILLISECONDS = 30_000;

export const WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES = Object.freeze({
  publicBlobOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  publicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  deployment: WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
} as const);

export type WorkshopMaterializedRegistryEnvironmentVariable =
  typeof WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES[
    keyof typeof WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
  ];

export class WorkshopMaterializedRegistryRuntimeConfigurationError extends Error {
  readonly code = 'WORKSHOP_MATERIALIZED_REGISTRY_RUNTIME_CONFIGURATION_INVALID' as const;

  constructor(readonly variableName: WorkshopMaterializedRegistryEnvironmentVariable) {
    super('Workshop materialized Registry runtime configuration is invalid');
    this.name = 'WorkshopMaterializedRegistryRuntimeConfigurationError';
  }
}

export type WorkshopMaterializedRegistryFetch = WorkshopRegistryFetch;

export type WorkshopMaterializedRegistryRuntime = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  fetchReleaseDocumentBytes: MaterializedReleaseDocumentByteFetcher;
  fetchOpeningDirectoryBytes: MaterializedOpeningDirectoryByteFetcher;
}>;

export type WorkshopMaterializedRegistryRuntimeOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetch?: WorkshopMaterializedRegistryFetch;
  currentPointerStore?: WorkshopBlobReadStorePort<'private'>;
  verifiedSnapshotCache?: MaterializedRegistryReaderOptions['verifiedSnapshotCache'];
  immutableObjectTimeoutMs?: number;
}>;

type MaterializedRegistryPublicationConfiguration = Readonly<{
  trustDomain: RegistryTrustDomain;
  publicOrigin: string;
}>;

function resolvePublicationConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): MaterializedRegistryPublicationConfiguration {
  let runtimeEnvironment;
  try {
    runtimeEnvironment = resolveWorkshopRuntimeEnvironment(environment);
  } catch {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.deployment,
    );
  }
  const publicBlobVariable = WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
    .publicBlobOrigin;
  const contentBaseUrl = registryContentBaseUrlSchema.safeParse(
    `${environment[publicBlobVariable]}/`,
  );
  if (!contentBaseUrl.success) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      publicBlobVariable,
    );
  }
  return Object.freeze({
    trustDomain: runtimeEnvironment === 'production' ? 'production' : 'preview',
    publicOrigin: contentBaseUrl.data.slice(0, -1),
  });
}

function decodeRawPublicKey(value: string): Uint8Array {
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.byteLength !== 32) throw new TypeError('Invalid public key');
    return Uint8Array.from(bytes);
  } catch {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    );
  }
}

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
    void reader.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function settleWithinRegistryObjectDeadline<Value>(
  operation: Promise<Value>,
  signal: AbortSignal,
): Promise<Value> {
  if (signal.aborted) {
    return Promise.reject(Object.assign(new TypeError('Registry object deadline exceeded'), {
      code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' as const,
    }));
  }
  return new Promise<Value>((resolve, reject) => {
    const abort = () => {
      reject(Object.assign(new TypeError('Registry object deadline exceeded'), {
        code: 'WORKSHOP_REGISTRY_OBJECT_TIMEOUT' as const,
      }));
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

async function fetchBoundedRegistryObject(
  fetchImplementation: WorkshopMaterializedRegistryFetch,
  url: string,
  cache: 'force-cache' | 'no-store',
  maximumByteLength: number,
  timeoutMilliseconds: number,
  expectedByteLength?: number,
): Promise<Uint8Array> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMilliseconds);
  try {
    const response = await settleWithinRegistryObjectDeadline(
      fetchImplementation(url, { cache, signal: controller.signal }),
      controller.signal,
    );
    return await readBoundedResponseBytes(
      response,
      maximumByteLength,
      controller.signal,
      expectedByteLength,
    );
  } finally {
    clearTimeout(timeout);
  }
}

function createCurrentPointerReader(
  configuredStore?: WorkshopBlobReadStorePort<'private'>,
): MaterializedRegistryCurrentPointerReader {
  let store = configuredStore;
  return async () => {
    store ??= createWorkshopBlobReadPlatform().privateStore;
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
  fetchImplementation: WorkshopMaterializedRegistryFetch,
  contentBaseUrl: string,
  timeoutMilliseconds: number,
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
      fetchImplementation,
      url,
      options.cache,
      REGISTRY_INDEX_MAX_CANONICAL_BYTES,
      timeoutMilliseconds,
    );
  };
}

function createReleaseDocumentByteFetcher(
  fetchImplementation: WorkshopMaterializedRegistryFetch,
  contentBaseUrl: string,
  timeoutMilliseconds: number,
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
      fetchImplementation,
      url,
      options.cache,
      options.expectedByteLength,
      timeoutMilliseconds,
      options.expectedByteLength,
    );
  };
}

function createOpeningDirectoryByteFetcher(
  fetchImplementation: WorkshopMaterializedRegistryFetch,
  contentBaseUrl: string,
  timeoutMilliseconds: number,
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
    return fetchBoundedRegistryObject(fetchImplementation, url, options.cache,
      options.expectedByteLength, timeoutMilliseconds, options.expectedByteLength);
  };
}

/**
 * Composes the public SSR reader without a database or legacy Registry service.
 * The mutable pointer is read through its narrow private Blob capability;
 * immutable content stays on authenticated public URLs derived from that pointer.
 * All trust material is fixed before any Registry bytes are accepted.
 */
export function createWorkshopMaterializedRegistryRuntime(
  options: WorkshopMaterializedRegistryRuntimeOptions = {},
): WorkshopMaterializedRegistryRuntime {
  const environment = options.environment ?? process.env;
  const fetchImplementation = options.fetch ?? fetchWorkshopRegistryObject;
  if (typeof fetchImplementation !== 'function') {
    throw new TypeError('Workshop materialized Registry fetch is unavailable');
  }
  const publication = resolvePublicationConfiguration(environment);
  const immutableObjectTimeoutMilliseconds =
    resolveImmutableObjectTimeoutMilliseconds(options.immutableObjectTimeoutMs);
  const publicKeys = readDymodPublicKeyRegistry(environment).data;
  if (publicKeys.trustDomain !== publication.trustDomain) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    );
  }
  const contentBaseUrl = registryContentBaseUrlSchema.parse(
    `${publication.publicOrigin}/`,
  );
  const keys = Object.entries(publicKeys.keys).map(([keyId, key]) => Object.freeze({
    keyId,
    rawPublicKey: decodeRawPublicKey(key.value),
  }));
  const loadSnapshot = createMaterializedRegistryReader({
    readCurrentPointer: createCurrentPointerReader(options.currentPointerStore),
    fetchImmutableBytes: createRegistryByteFetcher(
      fetchImplementation,
      contentBaseUrl,
      immutableObjectTimeoutMilliseconds,
    ),
    builtInTrustRoot: {
      trustDomain: publication.trustDomain,
      contentBaseUrl,
      keys,
    },
    verifiedSnapshotCache: options.verifiedSnapshotCache,
  });
  return Object.freeze({
    loadSnapshot,
    fetchOpeningDirectoryBytes: createOpeningDirectoryByteFetcher(
      fetchImplementation, contentBaseUrl, immutableObjectTimeoutMilliseconds,
    ),
    fetchReleaseDocumentBytes: createReleaseDocumentByteFetcher(
      fetchImplementation,
      contentBaseUrl,
      immutableObjectTimeoutMilliseconds,
    ),
  });
}

let runtime: WorkshopMaterializedRegistryRuntime | undefined;

/** Public materialized runtime configuration is resolved lazily per Node process. */
export function getWorkshopMaterializedRegistryRuntime(): WorkshopMaterializedRegistryRuntime {
  runtime ??= createWorkshopMaterializedRegistryRuntime();
  return runtime;
}

/** One request-owned, trust-verified generation for exact read-model leaves. */
export const loadWorkshopMaterializedRegistrySnapshot = cache(
  async (): Promise<MaterializedRegistrySnapshot> => (
    getWorkshopMaterializedRegistryRuntime().loadSnapshot()
  ),
);
