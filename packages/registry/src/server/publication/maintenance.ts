import 'server-only';

import {
  persistedCardManifestEnvelopeSchema,
  publishedCardEnvelope,
  publishedCardManifestSchema,
  type PublishedCardManifest,
} from '@daoyuan/domain/card-manifest';
import {
  createCardManifestExactNameIndex,
  validateCardManifestCatalogIntegrity,
  validateDecodedCardManifestCoreIntegrity,
  validateCardManifestCoreTargetIntegrity,
  validateCardManifestCatalogTargetIntegrity,
  type CardManifestExternalNodeV1,
} from '@daoyuan/rules/card-manifest-integrity';
import semver from 'semver';
import {
  normalizeReleaseRelations,
  DAOYUAN_CORE_ID,
} from '@daoyuan/domain/resolution/historical-relations';

import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  RegistrySnapshotFreshnessError,
  type RegistryIndex,
  type VerifiedRegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import type { RegistrySnapshotDescriptorWireV1 } from '@daoyuan/domain/registry/authority';
import {
  registrySnapshotPublicationSourceCodec,
} from '@daoyuan/registry/domain/snapshot-publication';

import type { RegistryMetadataPublicationRequestKind, RegistryQueueWriteResult } from './metadata-queue';
import {
  RegistryCardManifestDriftError,
  recomputeRegistryCardManifestDriftV1,
} from './card-manifest-drift';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import * as Effect from 'effect/Effect';
import { serviceError } from './service-failure';
import { awaitPort, promiseFunction } from '@daoyuan/effect-kit/ports';

const WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS = 24 * 60 * 60 * 1_000;

const BOOTSTRAP_SOURCE_CHANGED_AT = '1970-01-01T00:00:00.000Z';
const REGISTRY_MAINTENANCE_IDEMPOTENCY_EPOCH = 1;

export type RegistryMaintenanceBaseV1 =
  | Readonly<{ kind: 'empty' }>
  | Readonly<{
      kind: 'current';
      descriptor: RegistrySnapshotDescriptorWireV1;
      descriptorHash: string;
      verifiedIndex: VerifiedRegistryIndex;
    }>;

export type RegistryMaintenancePreparedRequestV1 = Readonly<{
  requestId: string;
  kind: RegistryMetadataPublicationRequestKind;
  status: 'pending' | 'running' | 'succeeded';
}>;

export type RegistryMaintenancePreparationInputV1 = Readonly<{
  idempotencyPrefix: string;
  sourceChangedAt: string;
  sourceEnvelope: unknown;
  expectedHeadDescriptorHash: string | null;
}>;

export interface WorkshopRegistryMaintenancePublicationPort {
  readMaintenanceBase(): Promise<RegistryMaintenanceBaseV1>;
  prepareMaintenanceRequest(
    input: RegistryMaintenancePreparationInputV1,
  ): Promise<RegistryMaintenancePreparedRequestV1>;
  publishRequest(requestId: string): Promise<RegistryQueueWriteResult>;
}

export type RegistryMaintenanceExecutionV1 = Readonly<{
  action:
    | Readonly<{
        kind: 'none';
        reason:
          | 'current'
          | 'descriptor_fresh'
          | 'registry_empty';
      }>
    | Readonly<{
        kind: 'card_manifests_changed' | 'snapshot_renewal';
        requestId: string;
        generation: string;
        recovery: 'committed' | 'recovered';
    }>;
}>;

type WorkshopRegistryMaintenanceErrorCode =
  | 'REGISTRY_MAINTENANCE_PUBLICATION_FAILED'
  | 'REGISTRY_MAINTENANCE_REQUEST_DIVERGED'
  | 'REGISTRY_MAINTENANCE_CATALOG_INVALID'
  | 'REGISTRY_MAINTENANCE_CURRENT_INVALID'
  | 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE'
  | 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED';

class WorkshopRegistryMaintenanceError extends Error {
  constructor(
    readonly code: WorkshopRegistryMaintenanceErrorCode,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'WorkshopRegistryMaintenanceError';
  }
}

export interface WorkshopRegistryMaintenanceService {
  runCardManifestReconciliation(): Promise<RegistryMaintenanceExecutionV1>;
  runScheduledMaintenance(): Promise<RegistryMaintenanceExecutionV1>;
}

type CreateWorkshopRegistryMaintenanceServiceOptions = Readonly<{
  publication: WorkshopRegistryMaintenancePublicationPort;
  loadCardManifests: () => Promise<readonly unknown[]>;
  now?: () => string;
}>;

type NormalizedCardManifestSet = Readonly<{
  hash: string;
  manifests: readonly PublishedCardManifest[];
}>;

type CurrentRegistryMaintenanceBaseV1 = Extract<
  RegistryMaintenanceBaseV1,
  { kind: 'current' }
>;

function catalogError(error: unknown): WorkshopRegistryMaintenanceError {
  return new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_CATALOG_INVALID',
    { cause: error },
  );
}

function currentBaseError(error: unknown): WorkshopRegistryMaintenanceError {
  return new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_CURRENT_INVALID',
    { cause: error },
  );
}

function assertMaintenanceBaseTime(
  descriptor: RegistrySnapshotDescriptorWireV1,
  observedAtEpochMilliseconds: number,
): void {
  try {
    assertRegistrySnapshotDescriptorFreshAtV1(
      descriptor,
      observedAtEpochMilliseconds,
    );
  } catch (error) {
    if (
      !(error instanceof RegistrySnapshotFreshnessError)
      || error.code !== 'REGISTRY_SNAPSHOT_EXPIRED'
    ) throw error;
  }
}

function verifyCurrentMaintenanceBase(
  base: CurrentRegistryMaintenanceBaseV1,
  observedAtEpochMilliseconds: number,
): CurrentRegistryMaintenanceBaseV1 {
  try {
    assertMaintenanceBaseTime(base.descriptor, observedAtEpochMilliseconds);
    // The publication reader already verified these bytes and their decoded
    // projection. Maintenance only binds that result to its descriptor.
    const { identity } = base.verifiedIndex;
    if (
      canonicalJsonSha256(base.descriptor) !== base.descriptorHash
      || base.descriptor.indexSha256 !== identity.sha256
      || base.descriptor.indexByteLength !== identity.byteLength
    ) {
      throw new TypeError('Registry maintenance base identity is inconsistent');
    }
    return base;
  } catch (error) {
    throw currentBaseError(error);
  }
}

function normalizeCardManifest(input: unknown): PublishedCardManifest {
  const decoded = persistedCardManifestEnvelopeSchema.safeParse(input);
  return decoded.success
    ? decoded.data.data
    : publishedCardManifestSchema.parse(input);
}

/** Hashes the sorted published envelopes, never an unversioned data shortcut. */
export function createRegistryCardManifestSetV1(
  inputs: readonly unknown[],
): NormalizedCardManifestSet {
  try {
    const manifests = inputs
      .map(normalizeCardManifest)
      .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion));
    createCardManifestExactNameIndex(manifests);
    const envelopes = manifests.map(publishedCardEnvelope);
    const hash = canonicalJsonSha256(envelopes);
    return Object.freeze({
      hash,
      manifests: Object.freeze(manifests),
    });
  } catch (error) {
    throw catalogError(error);
  }
}

function packageTargetStubs(
  index: RegistryIndex,
): readonly CardManifestExternalNodeV1[] {
  return Object.freeze(index.packages.map(({ packageId }) => ({
    id: packageId,
    dependencies: {},
    conflicts: {},
  })));
}

/**
 * Every installable release must keep its dependencies satisfiable by name.
 * Relations are read as resolution reads them: a historical card-component
 * dependency requires the core, or the official character-pool DLC, with its
 * signed range. A core dependency needs some target core version inside its
 * range. Packages come from the Index releases or its card manifests. Card components are never targets. Conflicts constrain nothing
 * here, and a release that conflicts with a card component is ineligible on
 * every card whatever the manifest set, so it places no requirement on it.
 */
function assertPackageDependencyTargets(
  manifests: readonly PublishedCardManifest[],
  index: RegistryIndex,
): void {
  const packageIds = new Set(index.packages.map(({ packageId }) => packageId));
  for (const manifest of manifests) {
    if ('preinstalledDlcs' in manifest) {
      for (const dlc of manifest.preinstalledDlcs ?? []) packageIds.add(dlc.packageId);
    }
  }
  const coreVersions = manifests.map(({ coreVersion }) => coreVersion);

  for (const pkg of index.packages) {
    for (const release of pkg.releases) {
      const relations = normalizeReleaseRelations(release);
      if (relations.ineligibleComponentIds.length > 0) continue;
      for (const { targetId, range } of relations.dependencies) {
        if (targetId === DAOYUAN_CORE_ID) {
          if (!coreVersions.some((version) => semver.satisfies(version, range))) {
            throw new TypeError(`No Registry core version satisfies ${range}`);
          }
        } else if (!packageIds.has(targetId)) {
          throw new TypeError(`Unknown Registry package target: ${targetId}`);
        }
      }
    }
  }
}

const validateCardManifestDrift = Effect.fn('registry.publication.validate-card-manifest-drift')(function* (
  target: NormalizedCardManifestSet,
  currentIndex: RegistryIndex | null,
): Effect.fn.Return<void, unknown> {
  try {
    if (currentIndex === null || currentIndex.packages.length === 0) {
      for (const manifest of target.manifests) {
        if ('components' in manifest) validateCardManifestCatalogIntegrity(manifest);
        else validateDecodedCardManifestCoreIntegrity(manifest);
      }
      return;
    }

    const externalTargets = packageTargetStubs(currentIndex);
    for (const manifest of target.manifests) {
      if ('components' in manifest) validateCardManifestCatalogTargetIntegrity(manifest, externalTargets);
      else validateCardManifestCoreTargetIntegrity(manifest, externalTargets);
    }
    assertPackageDependencyTargets(target.manifests, currentIndex);
  } catch (error) {
    throw catalogError(error);
  }

  yield* recomputeRegistryCardManifestDriftV1(
    target.manifests,
    currentIndex,
  ).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => {
      const code = error instanceof RegistryCardManifestDriftError
        && error.code === 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE'
        ? 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE'
        : 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED';
      return new WorkshopRegistryMaintenanceError(code, { cause: error });
    }),
  );
});

function maintenanceIdempotencyPrefix(
  kind: 'card-manifests' | 'snapshot-renewal',
  baseIdentity: string,
  targetHash: string,
): string {
  return (
    `maintenance:v${REGISTRY_MAINTENANCE_IDEMPOTENCY_EPOCH}:`
    + `${kind}:base:${baseIdentity}:target:${targetHash}`
  );
}

export const revalidateQueuedCardManifestDrift = Effect.fn('registry.publication.revalidate-queued-card-manifest-drift')(function* (input: Readonly<{
  idempotencyKey: string;
  target: NormalizedCardManifestSet;
  headDescriptorHash: string | null;
  currentIndex: RegistryIndex | null;
}>): Effect.fn.Return<void, unknown> {
  const { idempotencyKey, target, headDescriptorHash, currentIndex } = input;
  const prefix = maintenanceIdempotencyPrefix(
    'card-manifests', headDescriptorHash ?? 'bootstrap', target.hash,
  );
  // Preparation proved compatibility against the head locked into this key.
  // Redrive can compose against a newer head containing additional releases.
  if (idempotencyKey.startsWith(`${prefix}:retry:`)) return;
  yield* validateCardManifestDrift(target, currentIndex).pipe(
    Effect.catchDefect(Effect.fail),
    Effect.mapError((cause) => cause instanceof WorkshopRegistryMaintenanceError
      ? serviceError(
        cause.code,
        'source_integrity',
        cause.code === 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED',
        'Queued CardManifest changes could not be verified against the current Registry',
        { cause },
      )
      : cause),
  );
});

const publishPreparedRequest = Effect.fn('registry.publication.publish-prepared-request')(function* (
  publication: WorkshopRegistryMaintenancePublicationPort,
  prepared: RegistryMaintenancePreparedRequestV1,
): Effect.fn.Return<Extract<RegistryQueueWriteResult, { status: 'succeeded' }>, unknown> {
  const result = yield* awaitPort(publication.publishRequest(prepared.requestId));
  if (result.status === 'failed') {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_PUBLICATION_FAILED',
      { cause: result.cause },
    );
  }
  if (result.status !== 'succeeded' || result.kind !== prepared.kind) {
    throw new WorkshopRegistryMaintenanceError('REGISTRY_MAINTENANCE_REQUEST_DIVERGED');
  }
  return result;
});

function isRenewalDue(
  base: CurrentRegistryMaintenanceBaseV1,
  observedAtEpochMilliseconds: number,
): boolean {
  return Date.parse(base.descriptor.expiresAt) - observedAtEpochMilliseconds
    <= WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS;
}

const publishSnapshotRenewal = Effect.fn('registry.publication.publish-snapshot-renewal')(function* (
  publication: WorkshopRegistryMaintenancePublicationPort,
  base: CurrentRegistryMaintenanceBaseV1,
): Effect.fn.Return<RegistryMaintenanceExecutionV1, unknown> {
  const prepared = yield* awaitPort(publication.prepareMaintenanceRequest({
    idempotencyPrefix: maintenanceIdempotencyPrefix(
      'snapshot-renewal',
      base.descriptorHash,
      base.verifiedIndex.identity.sha256,
    ),
    sourceChangedAt: base.descriptor.createdAt,
    expectedHeadDescriptorHash: base.descriptorHash,
    sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
      kind: 'snapshot_renewal',
      indexIdentity: {
        sha256: base.verifiedIndex.identity.sha256,
        byteLength: base.verifiedIndex.identity.byteLength,
      },
    }),
  }));
  const published = yield* publishPreparedRequest(publication, prepared);
  return Object.freeze({
    action: Object.freeze({
      kind: 'snapshot_renewal',
      requestId: published.requestId,
      generation: published.generation,
      recovery: published.recovery,
    }),
  });
});

export function createWorkshopRegistryMaintenanceService(
  options: CreateWorkshopRegistryMaintenanceServiceOptions,
): WorkshopRegistryMaintenanceService {
  const now = options.now ?? (() => new Date().toISOString());

  const runCardManifestReconciliation = Effect.fn('registry.publication.run-card-manifest-reconciliation')(function* (): Effect.fn.Return<RegistryMaintenanceExecutionV1, unknown> {
    const observedBase = yield* awaitPort(options.publication.readMaintenanceBase());
    const target = createRegistryCardManifestSetV1(
      (yield* awaitPort(options.loadCardManifests())),
    );
    const observedAtEpochMilliseconds = Date.parse(now());
    const base = observedBase.kind === 'current'
      ? verifyCurrentMaintenanceBase(
          observedBase,
          observedAtEpochMilliseconds,
        )
      : observedBase;
    const current = base.kind === 'current'
      ? createRegistryCardManifestSetV1(base.verifiedIndex.current.cardManifests)
      : null;

    if (current?.hash !== target.hash) {
      yield* validateCardManifestDrift(
        target,
        base.kind === 'current' ? base.verifiedIndex.current : null,
      );
      const sourceChangedAt = base.kind === 'current'
        ? base.descriptor.createdAt
        : BOOTSTRAP_SOURCE_CHANGED_AT;
      const prepared = yield* awaitPort(options.publication.prepareMaintenanceRequest({
        idempotencyPrefix: maintenanceIdempotencyPrefix(
          'card-manifests',
          base.kind === 'current' ? base.descriptorHash : 'bootstrap',
          target.hash,
        ),
        sourceChangedAt,
        expectedHeadDescriptorHash: base.kind === 'current'
          ? base.descriptorHash
          : null,
        sourceEnvelope: registrySnapshotPublicationSourceCodec.encode({
          kind: 'card_manifests_changed',
          cardManifests: [...target.manifests],
        }),
      }));
      const published = yield* publishPreparedRequest(options.publication, prepared);
      return Object.freeze({
        action: Object.freeze({
          kind: 'card_manifests_changed',
          requestId: published.requestId,
          generation: published.generation,
          recovery: published.recovery,
        }),
      });
    }

    if (base.kind === 'empty') {
      // The only valid empty state necessarily entered the drift branch above.
      throw new WorkshopRegistryMaintenanceError(
        'REGISTRY_MAINTENANCE_CATALOG_INVALID',
      );
    }
    return Object.freeze({
      action: Object.freeze({ kind: 'none', reason: 'current' }),
    });
  });

  const runScheduledMaintenance = Effect.fn('registry.publication.run-scheduled-maintenance')(function* (): Effect.fn.Return<RegistryMaintenanceExecutionV1, unknown> {
    const observedBase = yield* awaitPort(options.publication.readMaintenanceBase());
    if (observedBase.kind === 'empty') {
      return Object.freeze({
        action: Object.freeze({ kind: 'none', reason: 'registry_empty' }),
      });
    }
    const observedAtEpochMilliseconds = Date.parse(now());
    const base = verifyCurrentMaintenanceBase(
      observedBase,
      observedAtEpochMilliseconds,
    );
    if (!isRenewalDue(base, observedAtEpochMilliseconds)) {
      return Object.freeze({
        action: Object.freeze({ kind: 'none', reason: 'descriptor_fresh' }),
      });
    }
    return yield* publishSnapshotRenewal(options.publication, base);
  });

  return Object.freeze({
    runCardManifestReconciliation: promiseFunction(runCardManifestReconciliation),
    runScheduledMaintenance: promiseFunction(runScheduledMaintenance),
  });
}
