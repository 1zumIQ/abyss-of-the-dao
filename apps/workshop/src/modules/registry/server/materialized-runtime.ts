import 'server-only';

import { Buffer } from 'node:buffer';

import { cache } from 'react';
import { z } from 'zod';

import { readDymodPublicKeyRegistry } from '@/modules/dymod/server';
import {
  publicationPublicOriginSchema,
  type PublicationEnvironment,
} from '@/modules/publication/domain';
import {
  REGISTRY_INDEX_MAX_CANONICAL_BYTES,
  REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
  registryContentBaseUrlSchema,
  registryIndexPathnameSchemaV1,
  registryReleaseDocumentPathnameSchemaV1,
} from '@/modules/registry/domain';

import {
  createMaterializedRegistryQuery,
  type MaterializedRegistryQuery,
} from './materialized-query';
import {
  loadMaterializedReleaseDocumentProjection,
  type MaterializedReleaseDocumentByteFetcher,
  type MaterializedReleaseDocumentProjectionV1,
} from './materialized-release-document';
import {
  createMaterializedRegistryReader,
  type MaterializedRegistryByteFetcher,
  type MaterializedRegistryReader,
  type MaterializedRegistrySnapshot,
} from './materialized-registry-reader';

const REGISTRY_CURRENT_PATHNAME = '/workshop-static/registry/v1/current.json';

export const WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES = Object.freeze({
  publicSiteOrigin: 'PUBLIC_SITE_ORIGIN',
  publicBlobOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  publicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
  deployment: 'VERCEL_ENV',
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

export type WorkshopMaterializedRegistryFetch = (
  input: string,
  init: Readonly<{ cache: RequestCache }>,
) => Promise<Response>;

export type WorkshopMaterializedRegistryRuntime = Readonly<{
  loadSnapshot: MaterializedRegistryReader;
  fetchReleaseDocumentBytes: MaterializedReleaseDocumentByteFetcher;
}>;

export type WorkshopMaterializedRegistryRuntimeOptions = Readonly<{
  environment?: Readonly<Record<string, string | undefined>>;
  fetch?: WorkshopMaterializedRegistryFetch;
}>;

export type WorkshopMaterializedRegistryContext = Readonly<{
  snapshot: MaterializedRegistrySnapshot;
  query: MaterializedRegistryQuery;
}>;

const publicOriginSchema = z.string().trim().min(1).max(2_048).url();
const vercelEnvironmentSchema = z.enum(['production', 'preview', 'development']);

type MaterializedRegistryPublicationConfiguration = Readonly<{
  trustDomain: PublicationEnvironment;
  publicOrigin: string;
}>;

function isLoopback(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

function resolvePublicSiteOrigin(
  environment: Readonly<Record<string, string | undefined>>,
): string {
  const variableName = WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
    .publicSiteOrigin;
  const parsed = publicOriginSchema.safeParse(environment[variableName]);
  if (!parsed.success) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(variableName);
  }
  const origin = new URL(parsed.data);
  if (
    origin.origin !== parsed.data
    || origin.username !== ''
    || origin.password !== ''
    || (
      origin.protocol !== 'https:'
      && !(origin.protocol === 'http:' && isLoopback(origin.hostname))
    )
  ) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(variableName);
  }
  return origin.origin;
}

function resolvePublicationConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): MaterializedRegistryPublicationConfiguration {
  const deploymentVariable = WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
    .deployment;
  const deployment = vercelEnvironmentSchema.safeParse(
    environment[deploymentVariable],
  );
  if (!deployment.success) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      deploymentVariable,
    );
  }
  const publicBlobVariable = WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
    .publicBlobOrigin;
  const publicOrigin = publicationPublicOriginSchema.safeParse(
    environment[publicBlobVariable],
  );
  if (!publicOrigin.success) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      publicBlobVariable,
    );
  }
  return Object.freeze({
    trustDomain: deployment.data === 'production' ? 'production' : 'preview',
    publicOrigin: publicOrigin.data,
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
  if (!/^(?:0|[1-9][0-9]*)$/u.test(raw)) throw new TypeError('Invalid content length');
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new TypeError('Invalid content length');
  return value;
}

async function readBoundedResponseBytes(
  response: Response,
  maximumByteLength: number,
  expectedByteLength?: number,
): Promise<Uint8Array> {
  if (!response.ok || response.body === null) throw new TypeError('Registry object unavailable');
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
    throw new TypeError('Registry object length mismatch');
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    byteLength += value.byteLength;
    if (byteLength > maximumByteLength) {
      await reader.cancel();
      throw new TypeError('Registry object exceeds its byte budget');
    }
    chunks.push(Uint8Array.from(value));
  }
  if (expectedByteLength !== undefined && byteLength !== expectedByteLength) {
    throw new TypeError('Registry object length mismatch');
  }
  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

function createRegistryByteFetcher(
  fetchImplementation: WorkshopMaterializedRegistryFetch,
  currentUrl: string,
  contentBaseUrl: string,
): MaterializedRegistryByteFetcher {
  return async (url, options) => {
    const maximumByteLength = url === currentUrl
      ? REGISTRY_SNAPSHOT_DESCRIPTOR_MAX_CANONICAL_BYTES
      : (() => {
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
          return REGISTRY_INDEX_MAX_CANONICAL_BYTES;
        })();
    return readBoundedResponseBytes(
      await fetchImplementation(url, { cache: options.cache }),
      maximumByteLength,
    );
  };
}

function createReleaseDocumentByteFetcher(
  fetchImplementation: WorkshopMaterializedRegistryFetch,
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
    return readBoundedResponseBytes(
      await fetchImplementation(url, { cache: options.cache }),
      options.expectedByteLength,
      options.expectedByteLength,
    );
  };
}

/**
 * Composes the public SSR reader without database, Blob credentials, or a
 * legacy Registry service. All trust material comes from server environment
 * configuration fixed before any Registry bytes are accepted.
 */
export function createWorkshopMaterializedRegistryRuntime(
  options: WorkshopMaterializedRegistryRuntimeOptions = {},
): WorkshopMaterializedRegistryRuntime {
  const environment = options.environment ?? process.env;
  const fetchImplementation = options.fetch ?? globalThis.fetch;
  if (typeof fetchImplementation !== 'function') {
    throw new TypeError('Workshop materialized Registry fetch is unavailable');
  }
  const publication = resolvePublicationConfiguration(environment);
  const publicKeys = readDymodPublicKeyRegistry(environment).data;
  if (publicKeys.trustDomain !== publication.trustDomain) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    );
  }
  const contentBaseUrl = registryContentBaseUrlSchema.parse(
    `${publication.publicOrigin}/`,
  );
  const currentUrl = `${resolvePublicSiteOrigin(environment)}${REGISTRY_CURRENT_PATHNAME}`;
  const keys = Object.entries(publicKeys.keys).map(([keyId, key]) => Object.freeze({
    keyId,
    rawPublicKey: decodeRawPublicKey(key.value),
  }));
  const loadSnapshot = createMaterializedRegistryReader({
    currentUrl,
    fetchBytes: createRegistryByteFetcher(
      fetchImplementation,
      currentUrl,
      contentBaseUrl,
    ),
    builtInTrustRoot: {
      trustDomain: publication.trustDomain,
      contentBaseUrl,
      keys,
    },
  });
  return Object.freeze({
    loadSnapshot,
    fetchReleaseDocumentBytes: createReleaseDocumentByteFetcher(
      fetchImplementation,
      contentBaseUrl,
    ),
  });
}

let runtime: WorkshopMaterializedRegistryRuntime | undefined;

/** Public materialized runtime configuration is resolved lazily per Node process. */
export function getWorkshopMaterializedRegistryRuntime(): WorkshopMaterializedRegistryRuntime {
  runtime ??= createWorkshopMaterializedRegistryRuntime();
  return runtime;
}

/** One request-owned, trust-verified generation shared by every public loader. */
export const loadWorkshopMaterializedRegistryContext = cache(
  async (): Promise<WorkshopMaterializedRegistryContext> => {
    const snapshot = await getWorkshopMaterializedRegistryRuntime().loadSnapshot();
    return Object.freeze({
      snapshot,
      query: createMaterializedRegistryQuery(snapshot),
    });
  },
);

/** Lazy public sections share both the request generation and one document read. */
export const loadWorkshopMaterializedReleaseDocument = cache(async (
  packageId: string,
  version: string,
): Promise<MaterializedReleaseDocumentProjectionV1> => {
  const context = await loadWorkshopMaterializedRegistryContext();
  return loadMaterializedReleaseDocumentProjection(
    context.snapshot,
    packageId,
    version,
    getWorkshopMaterializedRegistryRuntime().fetchReleaseDocumentBytes,
  );
});
