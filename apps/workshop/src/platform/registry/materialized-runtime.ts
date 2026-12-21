import 'server-only';

import { Buffer } from 'node:buffer';

import * as Effect from 'effect/Effect';
import { cache } from 'react';

import { declareFailures, portStep } from '@daoyuan/effect-kit/ports';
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
import { createMaterializedRegistryQuery, type MaterializedRegistryQuery } from '@daoyuan/registry/server/materialized/query';
import {
  createWorkshopMaterializedRegistryRuntime,
  type WorkshopMaterializedRegistryConfiguration,
  type WorkshopMaterializedRegistryRuntime,
} from '@daoyuan/registry/server/materialized/read-runtime';
import {
  declareSnapshotReadFailure,
  type MaterializedRegistryReadError,
  type MaterializedRegistrySnapshot,
} from '@daoyuan/registry/server/materialized/registry-reader';
import {
  loadVerifiedMaterializedReleaseDocument,
  readVerifiedMaterializedReleaseDocument,
  type MaterializedReleaseDocumentReadError,
} from '@daoyuan/registry/server/materialized/release-document';
import { assertRegistrySnapshotDescriptorFreshAtV1, RegistrySnapshotFreshnessError } from '@daoyuan/domain/registry/snapshot';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { loadWorkshopModalEntryWithDependencies } from '@daoyuan/registry/server/modal-entry';
import type { WorkshopPreviewEntryIdentity } from '@daoyuan/registry/domain/preview-route';

const WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES = Object.freeze({
  publicBlobOrigin: 'DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN',
  publicKeyRegistry: 'DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY',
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

function decodeRawPublicKey(value: string): Uint8Array {
  try {
    const bytes = Buffer.from(value, 'base64url');
    if (bytes.byteLength !== 32) throw new TypeError('Invalid public key');
    return Uint8Array.from(bytes);
  } catch (error) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.publicKeyRegistry,
      { cause: error },
    );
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
  const publicKeys = readDymodPublicKeyRegistry(environment).data;
  if (publicKeys.trustDomain !== trustDomain) {
    throw new WorkshopMaterializedRegistryRuntimeConfigurationError(
      WORKSHOP_MATERIALIZED_REGISTRY_ENVIRONMENT_VARIABLES.publicKeyRegistry,
    );
  }
  return Object.freeze({
    trustDomain,
    publicOrigin: contentBaseUrl.data.slice(0, -1),
    keys: Object.freeze(Object.entries(publicKeys.keys).map(([keyId, key]) => Object.freeze({
      keyId,
      rawPublicKey: decodeRawPublicKey(key.value),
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

export const loadWorkshopModalEntry = (params: WorkshopPreviewEntryIdentity) => (
  loadWorkshopModalEntryWithDependencies(params, {
    loadSnapshot: loadWorkshopMaterializedRegistrySnapshot,
    getRuntime: getWorkshopMaterializedRegistryRuntime,
    loadVerified: loadVerifiedMaterializedReleaseDocument,
  })
);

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
  return Effect.gen(function* () {
    const snapshot = yield* portStep(() => loadWorkshopMaterializedRegistrySnapshot(), declareSnapshotReadFailure);
    yield* declareFailures(
      Effect.try({
        try: () => assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, Date.now()),
        catch: (cause) => cause,
      }),
      (raised) => raised instanceof RegistrySnapshotFreshnessError ? raised : undefined,
    );
    const verified = yield* readVerifiedMaterializedReleaseDocument(
      snapshot,
      identity.packageId,
      identity.version,
      getWorkshopMaterializedRegistryRuntime().fetchReleaseDocumentBytes,
      admission,
    );
    return Object.freeze({
      contentBaseUrl: snapshot.descriptor.contentBaseUrl,
      document: verified.document,
    });
  }).pipe(
    // A release the current Registry does not offer is null, not a failure.
    Effect.catchTags({
      RegistryPackageNotFound: () => Effect.succeed(null),
      RegistryReleaseNotFound: () => Effect.succeed(null),
    }),
  );
}

export function loadWorkshopAvailableReleaseDocument(
  identity: Readonly<{ packageId: string; version: string }>,
) {
  return runPromise(readWorkshopReleaseDocument(identity, 'available'));
}
