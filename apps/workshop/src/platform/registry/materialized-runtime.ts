import 'server-only';

import { Buffer } from 'node:buffer';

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
import { createMaterializedRegistryQuery, type MaterializedRegistryQuery } from '@daoyuan/registry/server/materialized/query';
import {
  createWorkshopMaterializedRegistryRuntime,
  type WorkshopMaterializedRegistryConfiguration,
  type WorkshopMaterializedRegistryRuntime,
} from '@daoyuan/registry/server/materialized/read-runtime';
import type { MaterializedRegistrySnapshot } from '@daoyuan/registry/server/materialized/registry-reader';
import { loadVerifiedMaterializedReleaseDocument } from '@daoyuan/registry/server/materialized/release-document';
import { projectMaterializedArtifactAdmission } from '@daoyuan/registry/server/materialized/artifact';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import { assertRegistrySnapshotDescriptorFreshAtV1 } from '@daoyuan/domain/registry/snapshot';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import { loadWorkshopModalEntryWithDependencies } from '@daoyuan/registry/server/modal-entry';
import type { WorkshopModalEntryRouteParams } from '@daoyuan/registry/domain/preview-route';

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
  (): Promise<MaterializedRegistrySnapshot> => runPromise(portStep(
    () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
  )),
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

export const loadWorkshopModalEntry = (params: WorkshopModalEntryRouteParams) => (
  loadWorkshopModalEntryWithDependencies(params, {
    loadSnapshot: loadWorkshopMaterializedRegistrySnapshot,
    getRuntime: getWorkshopMaterializedRegistryRuntime,
    loadVerified: loadVerifiedMaterializedReleaseDocument,
  })
);

/**
 * The verified ReleaseDocument of one currently available release with the
 * content origin its asset pathnames resolve against, or null when the current
 * Registry does not offer that release.
 */
export function loadWorkshopAvailableReleaseDocument(
  identity: Readonly<{ packageId: string; version: string }>,
): Promise<Readonly<{ contentBaseUrl: string; document: ReleaseDocument }> | null> {
  return runPromise(Effect.gen(function* () {
    const snapshot = yield* portStep(() => loadWorkshopMaterializedRegistrySnapshot());
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, Date.now());
    projectMaterializedArtifactAdmission(snapshot, identity);
    const verified = yield* portStep(() => loadVerifiedMaterializedReleaseDocument(
      snapshot,
      identity.packageId,
      identity.version,
      getWorkshopMaterializedRegistryRuntime().fetchReleaseDocumentBytes,
    ));
    return Object.freeze({
      contentBaseUrl: snapshot.descriptor.contentBaseUrl,
      document: verified.document,
    });
  }).pipe(
    // The admission checks throw the Registry's refusal, a failure like a rejected read.
    Effect.catchDefect(Effect.fail),
    // A release the current Registry does not offer is null, not a failure.
    Effect.catchIf(isMissingRegistryRelease, () => Effect.succeed(null)),
  ));
}

function isMissingRegistryRelease(error: unknown): boolean {
  return error instanceof WorkshopRegistryError
    && (error.code === 'PACKAGE_NOT_FOUND' || error.code === 'RELEASE_NOT_FOUND');
}

/**
 * The verified ReleaseDocument of one exact release the current Registry
 * lists, yanked or not, with its availability; null when the Registry lists no
 * such release of an available package.
 */
export function loadWorkshopListedReleaseDocument(
  identity: Readonly<{ packageId: string; version: string }>,
): Promise<Readonly<{ availability: 'available' | 'yanked'; document: ReleaseDocument }> | null> {
  return runPromise(Effect.gen(function* () {
    const snapshot = yield* portStep(() => loadWorkshopMaterializedRegistrySnapshot());
    assertRegistrySnapshotDescriptorFreshAtV1(snapshot.descriptor, Date.now());
    const verified = yield* portStep(() => loadVerifiedMaterializedReleaseDocument(
      snapshot,
      identity.packageId,
      identity.version,
      getWorkshopMaterializedRegistryRuntime().fetchReleaseDocumentBytes,
    ));
    return Object.freeze({
      availability: verified.release.availability,
      document: verified.document,
    });
  }).pipe(
    // The freshness and admission checks throw the Registry's refusal, a failure like a rejected read.
    Effect.catchDefect(Effect.fail),
    // A release the current Registry does not list is null, not a failure.
    Effect.catchIf(isMissingRegistryRelease, () => Effect.succeed(null)),
  ));
}
