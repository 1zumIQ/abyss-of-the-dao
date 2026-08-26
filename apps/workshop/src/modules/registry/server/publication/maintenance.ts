import 'server-only';

import { createHash } from 'node:crypto';

import {
  cardManifestCodec,
  cardManifestDataSchemaV1,
  createCardManifestExactNameIndex,
  validateCardManifestCatalogIntegrity,
  validateCardManifestCatalogTargetIntegrity,
  type CardManifestDataV1,
  type CardManifestExternalNodeV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';

import {
  assertRegistrySnapshotDescriptorFreshAtV1,
  RegistrySnapshotFreshnessError,
  registryCardManifestSchemaV1,
  registrySnapshotPublicationSourceCodec,
  verifyRegistryIndexBytesAgainstDescriptorV1,
  type RegistryCardManifestV1,
  type RegistryIndex,
  type RegistrySnapshotDescriptorWireV1,
  type VerifiedRegistryIndex,
} from '@/modules/registry/domain';

import type {
  RegistryMetadataQueueDrainResult,
  RegistryMetadataPublicationRequestKind,
  WorkshopRegistryMetadataQueueDrainer,
} from './metadata-queue';
import {
  RegistryCardManifestDriftError,
  recomputeRegistryCardManifestDriftV1,
} from './card-manifest-drift';

export const WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS = 4;
export const WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS = 24 * 60 * 60 * 1_000;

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

export interface WorkshopRegistryMaintenancePublicationPort
  extends WorkshopRegistryMetadataQueueDrainer {
  readMaintenanceBase(): Promise<RegistryMaintenanceBaseV1>;
  prepareMaintenanceRequest(
    input: RegistryMaintenancePreparationInputV1,
  ): Promise<RegistryMaintenancePreparedRequestV1>;
  publishPreparedSnapshotRenewal(
    requestId: string,
  ): Promise<RegistryMetadataQueueDrainResult>;
}

export type RegistryMaintenanceInitialDrainSummaryV1 = Readonly<{
  succeededCount: number;
  recoveredCount: number;
  hasMore: boolean;
}>;

export type RegistryMaintenanceExecutionV1 = Readonly<{
  initialDrain: RegistryMaintenanceInitialDrainSummaryV1;
  action:
    | Readonly<{
        kind: 'none';
        reason:
          | 'current'
          | 'descriptor_fresh'
          | 'registry_empty'
          | 'backlog_remaining';
      }>
    | Readonly<{
        kind: 'card_manifests_changed' | 'snapshot_renewal';
        requestId: string;
        generation: string;
        recovery: 'committed' | 'recovered';
      }>;
}>;

export function didWorkshopRegistryMaintenanceCommitGeneration(
  execution: RegistryMaintenanceExecutionV1,
): boolean {
  return execution.initialDrain.succeededCount > 0
    || execution.action.kind !== 'none';
}

export type WorkshopRegistryMaintenanceErrorCode =
  | 'REGISTRY_MAINTENANCE_QUEUE_BLOCKED'
  | 'REGISTRY_MAINTENANCE_PUBLICATION_FAILED'
  | 'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED'
  | 'REGISTRY_MAINTENANCE_REQUEST_DIVERGED'
  | 'REGISTRY_MAINTENANCE_CATALOG_INVALID'
  | 'REGISTRY_MAINTENANCE_CURRENT_INVALID'
  | 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE'
  | 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED';

export class WorkshopRegistryMaintenanceError extends Error {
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

export type CreateWorkshopRegistryMaintenanceServiceOptions = Readonly<{
  publication: WorkshopRegistryMaintenancePublicationPort;
  loadCardManifests: () => Promise<readonly unknown[]>;
  now?: () => string;
}>;

type NormalizedCardManifestSet = Readonly<{
  hash: string;
  manifests: readonly RegistryCardManifestV1[];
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

async function verifyCurrentMaintenanceBase(
  base: CurrentRegistryMaintenanceBaseV1,
  observedAtEpochMilliseconds: number,
): Promise<CurrentRegistryMaintenanceBaseV1> {
  try {
    assertMaintenanceBaseTime(base.descriptor, observedAtEpochMilliseconds);
    const verifiedIndex = await verifyRegistryIndexBytesAgainstDescriptorV1(
      base.descriptor,
      base.verifiedIndex.identity.bytes,
    );
    const descriptorHash = createHash('sha256')
      .update(requireCanonicalJson(base.descriptor), 'utf8')
      .digest('hex');
    if (
      descriptorHash !== base.descriptorHash
      || base.verifiedIndex.identity.sha256 !== verifiedIndex.identity.sha256
      || base.verifiedIndex.identity.byteLength !== verifiedIndex.identity.byteLength
      || base.verifiedIndex.identity.canonicalJson !== verifiedIndex.identity.canonicalJson
      || base.verifiedIndex.sourceSchemaVersion !== verifiedIndex.sourceSchemaVersion
      || requireCanonicalJson(base.verifiedIndex.current)
        !== requireCanonicalJson(verifiedIndex.current)
    ) {
      throw new TypeError('Registry maintenance base identity is inconsistent');
    }
    return Object.freeze({ ...base, verifiedIndex });
  } catch (error) {
    throw currentBaseError(error);
  }
}

function normalizeCardManifest(input: unknown): CardManifestDataV1 {
  const decoded = cardManifestCodec.safeDecode(input);
  return decoded.success
    ? decoded.data.data
    : cardManifestDataSchemaV1.parse(input);
}

/** Hashes the sorted current v1 envelopes, never an unversioned data shortcut. */
export function createRegistryCardManifestSetV1(
  inputs: readonly unknown[],
): NormalizedCardManifestSet {
  try {
    const manifests = inputs
      .map(normalizeCardManifest)
      .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion));
    createCardManifestExactNameIndex(manifests);
    const envelopes = manifests.map((manifest) => cardManifestCodec.encode(manifest));
    const hash = createHash('sha256')
      .update(requireCanonicalJson(envelopes), 'utf8')
      .digest('hex');
    return Object.freeze({
      hash,
      manifests: Object.freeze(manifests.map((manifest) => (
        registryCardManifestSchemaV1.parse(manifest)
      ))),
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

function assertPackageRelationTargets(
  manifests: readonly RegistryCardManifestV1[],
  index: RegistryIndex,
): void {
  const packageIds = new Set(index.packages.map(({ packageId }) => packageId));
  const componentVersions = new Map<string, string[]>();
  for (const manifest of manifests) {
    for (const component of manifest.components) {
      const versions = componentVersions.get(component.id) ?? [];
      versions.push(manifest.coreVersion);
      componentVersions.set(component.id, versions);
    }
  }

  for (const pkg of index.packages) {
    for (const release of pkg.releases) {
      for (const relationMap of [release.dependencies, release.conflicts]) {
        for (const [targetId, range] of Object.entries(relationMap)) {
          if (targetId.startsWith('dlc:') || targetId.startsWith('mod:')) {
            if (!packageIds.has(targetId)) {
              throw new TypeError(`Unknown Registry package target: ${targetId}`);
            }
            continue;
          }
          const versions = componentVersions.get(targetId);
          if (
            versions === undefined
            || !versions.some((version) => semver.satisfies(version, range))
          ) {
            throw new TypeError(`Unknown Registry CardComponent target: ${targetId}`);
          }
        }
      }
    }
  }
}

async function validateCardManifestDrift(
  target: NormalizedCardManifestSet,
  currentIndex: RegistryIndex | null,
): Promise<void> {
  try {
    if (currentIndex === null || currentIndex.packages.length === 0) {
      for (const manifest of target.manifests) {
        validateCardManifestCatalogIntegrity(manifest);
      }
      return;
    }

    const externalTargets = packageTargetStubs(currentIndex);
    for (const manifest of target.manifests) {
      validateCardManifestCatalogTargetIntegrity(manifest, externalTargets);
    }
    assertPackageRelationTargets(target.manifests, currentIndex);
  } catch (error) {
    throw catalogError(error);
  }

  try {
    await recomputeRegistryCardManifestDriftV1(
      target.manifests,
      currentIndex,
    );
  } catch (error) {
    const code = error instanceof RegistryCardManifestDriftError
      && error.code === 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE'
      ? 'REGISTRY_MAINTENANCE_DRIFT_INCOMPATIBLE'
      : 'REGISTRY_MAINTENANCE_DRIFT_RECOMPUTATION_FAILED';
    throw new WorkshopRegistryMaintenanceError(code, { cause: error });
  }
}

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

function queueFailure(result: RegistryMetadataQueueDrainResult): never {
  if (result.status === 'blocked') {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_QUEUE_BLOCKED',
    );
  }
  if (result.status === 'reconciliation_required') {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED',
    );
  }
  throw new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_PUBLICATION_FAILED',
  );
}

async function drainInitialQueue(
  publication: WorkshopRegistryMaintenancePublicationPort,
): Promise<RegistryMaintenanceInitialDrainSummaryV1> {
  let succeededCount = 0;
  let recoveredCount = 0;
  for (
    let attempt = 0;
    attempt < WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS;
    attempt += 1
  ) {
    const result = await publication.drainNextMetadataRequest();
    if (result.status === 'empty') {
      return Object.freeze({ succeededCount, recoveredCount, hasMore: false });
    }
    if (result.status !== 'succeeded') queueFailure(result);
    succeededCount += 1;
    if (result.recovery === 'recovered') recoveredCount += 1;
    if (!result.hasMore) {
      return Object.freeze({ succeededCount, recoveredCount, hasMore: false });
    }
  }
  return Object.freeze({ succeededCount, recoveredCount, hasMore: true });
}

async function publishPreparedRequest(
  publication: WorkshopRegistryMaintenancePublicationPort,
  prepared: RegistryMaintenancePreparedRequestV1,
): Promise<Extract<RegistryMetadataQueueDrainResult, { status: 'succeeded' }>> {
  if (prepared.status === 'succeeded') {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED',
    );
  }
  const result = await publication.drainNextMetadataRequest();
  if (result.status !== 'succeeded') queueFailure(result);
  if (result.requestId !== prepared.requestId || result.kind !== prepared.kind) {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
    );
  }
  return result;
}

function isRenewalDue(
  base: CurrentRegistryMaintenanceBaseV1,
  observedAtEpochMilliseconds: number,
): boolean {
  return Date.parse(base.descriptor.expiresAt) - observedAtEpochMilliseconds
    <= WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS;
}

async function publishSnapshotRenewal(
  publication: WorkshopRegistryMaintenancePublicationPort,
  base: CurrentRegistryMaintenanceBaseV1,
  initialDrain: RegistryMaintenanceInitialDrainSummaryV1,
): Promise<RegistryMaintenanceExecutionV1> {
  const prepared = await publication.prepareMaintenanceRequest({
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
  });
  if (prepared.status === 'succeeded') {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED',
    );
  }
  const published = await publication.publishPreparedSnapshotRenewal(
    prepared.requestId,
  );
  if (published.status !== 'succeeded') queueFailure(published);
  if (
    published.requestId !== prepared.requestId
    || published.kind !== 'snapshot_renewal'
  ) {
    throw new WorkshopRegistryMaintenanceError(
      'REGISTRY_MAINTENANCE_REQUEST_DIVERGED',
    );
  }
  return Object.freeze({
    initialDrain,
    action: Object.freeze({
      kind: 'snapshot_renewal',
      requestId: published.requestId,
      generation: published.generation,
      recovery: published.recovery,
    }),
  });
}

export function createWorkshopRegistryMaintenanceService(
  options: CreateWorkshopRegistryMaintenanceServiceOptions,
): WorkshopRegistryMaintenanceService {
  const now = options.now ?? (() => new Date().toISOString());

  async function runCardManifestReconciliation(): Promise<
    RegistryMaintenanceExecutionV1
  > {
    const initialDrain = await drainInitialQueue(options.publication);
    if (initialDrain.hasMore) {
      return Object.freeze({
        initialDrain,
        action: Object.freeze({ kind: 'none', reason: 'backlog_remaining' }),
      });
    }
    const observedBase = await options.publication.readMaintenanceBase();
    const target = createRegistryCardManifestSetV1(
      await options.loadCardManifests(),
    );
    const observedAtEpochMilliseconds = Date.parse(now());
    const base = observedBase.kind === 'current'
      ? await verifyCurrentMaintenanceBase(
          observedBase,
          observedAtEpochMilliseconds,
        )
      : observedBase;
    const current = base.kind === 'current'
      ? createRegistryCardManifestSetV1(base.verifiedIndex.current.cardManifests)
      : null;

    if (current?.hash !== target.hash) {
      await validateCardManifestDrift(
        target,
        base.kind === 'current' ? base.verifiedIndex.current : null,
      );
      const sourceChangedAt = base.kind === 'current'
        ? base.descriptor.createdAt
        : BOOTSTRAP_SOURCE_CHANGED_AT;
      const prepared = await options.publication.prepareMaintenanceRequest({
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
      });
      const published = await publishPreparedRequest(options.publication, prepared);
      return Object.freeze({
        initialDrain,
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
      initialDrain,
      action: Object.freeze({ kind: 'none', reason: 'current' }),
    });
  }

  async function runScheduledMaintenance(): Promise<
    RegistryMaintenanceExecutionV1
  > {
    const initialDrain = await drainInitialQueue(options.publication);
    if (initialDrain.hasMore) {
      return Object.freeze({
        initialDrain,
        action: Object.freeze({ kind: 'none', reason: 'backlog_remaining' }),
      });
    }
    const observedBase = await options.publication.readMaintenanceBase();
    if (observedBase.kind === 'empty') {
      return Object.freeze({
        initialDrain,
        action: Object.freeze({ kind: 'none', reason: 'registry_empty' }),
      });
    }
    const observedAtEpochMilliseconds = Date.parse(now());
    const base = await verifyCurrentMaintenanceBase(
      observedBase,
      observedAtEpochMilliseconds,
    );
    if (!isRenewalDue(base, observedAtEpochMilliseconds)) {
      return Object.freeze({
        initialDrain,
        action: Object.freeze({ kind: 'none', reason: 'descriptor_fresh' }),
      });
    }
    return publishSnapshotRenewal(options.publication, base, initialDrain);
  }

  return Object.freeze({
    runCardManifestReconciliation,
    runScheduledMaintenance,
  });
}
