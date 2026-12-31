import 'server-only';

import * as Effect from 'effect/Effect';
import { cache } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import type { RegistryTrustDomain } from '@daoyuan/domain/registry/snapshot';
import { registryContentBaseUrlSchema } from '@daoyuan/domain/registry/authority';
import {
  WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
  requireWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import { readDymodPublicKeyRegistry } from '@/platform/dymod-keys/public-key-registry';
import { createWorkshopBlobReadPlatform } from '#workshop/provider/blob-read';
import { fetchWorkshopRegistryObject } from '#workshop/provider/registry-fetch';
import { createMaterializedRegistryPublicReader, type MaterializedRegistryPublicReader } from '@daoyuan/registry/server/materialized/public-reader';
import { createMaterializedRegistryQuery, type MaterializedRegistryQuery } from '@daoyuan/registry/server/materialized/query';
import {
  createWorkshopMaterializedRegistryRuntime,
  type WorkshopMaterializedRegistryConfiguration,
  type WorkshopMaterializedRegistryRuntime,
} from '@daoyuan/registry/server/materialized/read-runtime';
import type {
  MaterializedRegistryReadError,
  MaterializedRegistrySnapshot,
} from '@daoyuan/registry/server/materialized/registry-reader';
import {
  readFreshMaterializedReleaseDocument,
  type MaterializedReleaseDocumentReadError,
} from '@daoyuan/registry/server/materialized/release-document';
import type { RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { readWorkshopModalEntry } from '@daoyuan/registry/server/modal-entry';
import type { WorkshopPreviewEntryIdentity } from '@daoyuan/registry/domain/preview-route';
import { decodeCanonicalBase64Url } from '@daoyuan/schema/base64';

const WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES = Object.freeze({
  publicBlobOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  deployment: WORKSHOP_RUNTIME_ENVIRONMENT_VARIABLE,
} as const);

type WorkshopMaterializedRegistryEnvironmentVariable =
  typeof WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES[
    keyof typeof WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES
  ];

class WorkshopMaterializedRegistryRuntimeConfigurationError extends Error {
  readonly code = 'WORKSHOP_MATERIALIZED_REGISTRY_RUNTIME_CONFIGURATION_INVALID' as const;

  constructor(readonly variableName: WorkshopMaterializedRegistryEnvironmentVariable, options?: ErrorOptions) {
    super('Workshop materialized Registry runtime configuration is invalid', options);
    this.name = 'WorkshopMaterializedRegistryRuntimeConfigurationError';
  }
}

/** Fixes the deployment's trust domain, content origin and Registry keys from its configuration. */
export function resolveWorkshopMaterializedRegistryConfiguration(
  environment: Readonly<Record<string, string | undefined>>,
): WorkshopMaterializedRegistryConfiguration {
  let trustDomain: RegistryTrustDomain;
  try {
    trustDomain = requireWorkshopDeploymentEnvironment(environment);
  } catch (error) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.deployment,
      { cause: error },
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
  // The reader refuses keys of another trust domain.
  const publicKeys = readDymodPublicKeyRegistry(environment).data;
  return Object.freeze({
    trustDomain,
    publicOrigin: contentBaseUrl.data.slice(0, -1),
    keys: Object.freeze(Object.entries(publicKeys.keys).map(([keyId, key]) => Object.freeze({
      keyId,
      // The registry codec already checked that each value is one canonical 32-byte key.
      rawPublicKey: decodeCanonicalBase64Url(key.value)!,
    }))),
  });
}

let runtime: WorkshopMaterializedRegistryRuntime | undefined;

/**
 * Composes the public SSR reader without a database or legacy Registry service.
 * Public materialized runtime configuration is resolved lazily per Node process.
 */
export function getWorkshopMaterializedRegistryRuntime(): WorkshopMaterializedRegistryRuntime {
  runtime ??= createWorkshopMaterializedRegistryRuntime({
    configuration: resolveWorkshopMaterializedRegistryConfiguration(process.env),
    fetch: fetchWorkshopRegistryObject,
    currentPointerStore: () => createWorkshopBlobReadPlatform().privateStore,
  });
  return runtime;
}

/** One request-owned, trust-verified generation for exact read-model leaves. */
const loadWorkshopMaterializedRegistrySnapshot = cache(
  (): Promise<MaterializedRegistrySnapshot> => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
);

function releaseReader() {
  const { fetchReleaseDocumentBytes, releaseDocuments } = getWorkshopMaterializedRegistryRuntime();
  return { loadSnapshot: loadWorkshopMaterializedRegistrySnapshot, fetchReleaseDocumentBytes, releaseDocuments };
}

// HTTP partitions and rendered pages share the materialized reader. The
// reader retains no request, only the runtime's verified evidence cache.
let publicReader: MaterializedRegistryPublicReader | undefined;

export function getWorkshopPublicRegistryReader(): MaterializedRegistryPublicReader {
  return publicReader ??= createMaterializedRegistryPublicReader(releaseReader());
}

type WorkshopMaterializedRegistryContext = Readonly<{
  snapshot: MaterializedRegistrySnapshot;
  query: MaterializedRegistryQuery;
}>;

/** One request-owned generation shared by the composite public Registry pages. */
export const loadWorkshopMaterializedRegistryContext = cache(
  (): Promise<WorkshopMaterializedRegistryContext> => runPromise(
    portStep(() => loadWorkshopMaterializedRegistrySnapshot()).pipe(Effect.map((snapshot) => Object.freeze({
      snapshot,
      query: createMaterializedRegistryQuery(snapshot),
    }))),
  ),
);

export const loadWorkshopModalEntry = (params: WorkshopPreviewEntryIdentity) =>
  runPromise(Effect.suspend(() => readWorkshopModalEntry(params, releaseReader())));

/**
 * The verified ReleaseDocument of one listed or available release with the
 * content origin its asset pathnames resolve against, or null when the current
 * Registry does not offer that release.
 */
export function readWorkshopReleaseDocument(
  identity: Readonly<{ packageId: string; version: string }>,
  admission: 'listed' | 'available',
): Effect.Effect<
  Readonly<{ contentBaseUrl: string; document: ReleaseDocument }> | null,
  MaterializedRegistryReadError | RegistrySnapshotFreshnessError | MaterializedReleaseDocumentReadError
> {
  return Effect.suspend(() => readFreshMaterializedReleaseDocument(releaseReader(), identity, admission)).pipe(
    Effect.map(verified => verified && Object.freeze({
      contentBaseUrl: verified.contentBaseUrl,
      document: verified.document,
    })),
  );
}

export function loadWorkshopAvailableReleaseDocument(
  identity: Readonly<{ packageId: string; version: string }>,
) {
  return runPromise(readWorkshopReleaseDocument(identity, 'available'));
}
