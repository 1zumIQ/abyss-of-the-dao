import 'server-only';

import { createHash } from 'node:crypto';

import {
  cardManifestCodec,
  cardManifestDataSchemaV2,
  createCardManifestExactNameIndex,
  validateCardManifestCatalogIntegrity,
  validateCardManifestCatalogTargetIntegrity,
  type CardManifestDataV2,
  type CardManifestExternalNodeV1,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import semver from 'semver';

import {
  registryCardManifestSchemaV1,
  registrySnapshotPublicationSourceCodec,
  type RegistryCardManifestV1,
  type RegistryIndexWireV1,
  type RegistrySnapshotDescriptorWireV1,
  type VerifiedRegistryCanonicalWireBytes,
} from '@/modules/registry/domain';

import type {
  RegistryMetadataQueueDrainResult,
  RegistryMetadataPublicationRequestKind,
  WorkshopRegistryMetadataQueueDrainer,
} from './metadata-queue';

export const WORKSHOP_REGISTRY_MAINTENANCE_MAX_INITIAL_DRAINS = 4;
export const WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS = 24 * 60 * 60 * 1_000;

const BOOTSTRAP_SOURCE_CHANGED_AT = '1970-01-01T00:00:00.000Z';

export type RegistryMaintenanceBaseV1 =
  | Readonly<{ kind: 'empty' }>
  | Readonly<{
      kind: 'current';
      descriptor: RegistrySnapshotDescriptorWireV1;
      descriptorHash: string;
      verifiedIndex: VerifiedRegistryCanonicalWireBytes<RegistryIndexWireV1>;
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
}

export type RegistryMaintenanceInitialDrainSummaryV1 = Readonly<{
  succeededCount: number;
  recoveredCount: number;
}>;

export type RegistryMaintenanceExecutionV1 = Readonly<{
  initialDrain: RegistryMaintenanceInitialDrainSummaryV1;
  action:
    | Readonly<{
        kind: 'none';
        reason: 'current' | 'descriptor_fresh';
      }>
    | Readonly<{
        kind: 'card_manifests_changed' | 'snapshot_renewal';
        requestId: string;
        generation: string;
        recovery: 'committed' | 'recovered';
      }>;
}>;

export type WorkshopRegistryMaintenanceErrorCode =
  | 'REGISTRY_MAINTENANCE_QUEUE_BLOCKED'
  | 'REGISTRY_MAINTENANCE_QUEUE_LIMIT_REACHED'
  | 'REGISTRY_MAINTENANCE_PUBLICATION_FAILED'
  | 'REGISTRY_MAINTENANCE_RECONCILIATION_REQUIRED'
  | 'REGISTRY_MAINTENANCE_REQUEST_DIVERGED'
  | 'REGISTRY_MAINTENANCE_CATALOG_INVALID'
  | 'REGISTRY_MAINTENANCE_RESOLVER_REQUIRED';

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
  runMaintenance(): Promise<RegistryMaintenanceExecutionV1>;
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

function catalogError(error: unknown): WorkshopRegistryMaintenanceError {
  return new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_CATALOG_INVALID',
    { cause: error },
  );
}

function normalizeCardManifest(input: unknown): CardManifestDataV2 {
  const decoded = cardManifestCodec.safeDecode(input);
  return decoded.success
    ? decoded.data.data
    : cardManifestDataSchemaV2.parse(input);
}

/** Hashes the sorted current V2 envelopes, never an unversioned data shortcut. */
export function createRegistryCardManifestSetV2(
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
  index: RegistryIndexWireV1,
): readonly CardManifestExternalNodeV1[] {
  return Object.freeze(index.packages.map(({ packageId }) => ({
    id: packageId,
    dependencies: {},
    conflicts: {},
  })));
}

function assertPackageRelationTargets(
  manifests: readonly RegistryCardManifestV1[],
  index: RegistryIndexWireV1,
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

function validateCardManifestDrift(
  target: NormalizedCardManifestSet,
  currentIndex: RegistryIndexWireV1 | null,
): void {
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

  // An Index with package releases needs an exact version selection to prove
  // cycle freedom and core closure. Until the accepted PubGrub bridge exists,
  // do not collapse all releases into a made-up union graph.
  throw new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_RESOLVER_REQUIRED',
  );
}

function maintenanceIdempotencyPrefix(
  kind: 'card-manifests' | 'snapshot-renewal',
  baseIdentity: string,
  targetHash: string,
): string {
  return `maintenance:${kind}:base:${baseIdentity}:target:${targetHash}`;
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
      return Object.freeze({ succeededCount, recoveredCount });
    }
    if (result.status !== 'succeeded') queueFailure(result);
    succeededCount += 1;
    if (result.recovery === 'recovered') recoveredCount += 1;
  }
  throw new WorkshopRegistryMaintenanceError(
    'REGISTRY_MAINTENANCE_QUEUE_LIMIT_REACHED',
  );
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

export function createWorkshopRegistryMaintenanceService(
  options: CreateWorkshopRegistryMaintenanceServiceOptions,
): WorkshopRegistryMaintenanceService {
  const now = options.now ?? (() => new Date().toISOString());

  async function runMaintenance(): Promise<RegistryMaintenanceExecutionV1> {
    const initialDrain = await drainInitialQueue(options.publication);
    const [base, target] = await Promise.all([
      options.publication.readMaintenanceBase(),
      options.loadCardManifests().then(createRegistryCardManifestSetV2),
    ]);
    const current = base.kind === 'current'
      ? createRegistryCardManifestSetV2(base.verifiedIndex.wire.cardManifests)
      : null;

    if (current?.hash !== target.hash) {
      validateCardManifestDrift(
        target,
        base.kind === 'current' ? base.verifiedIndex.wire : null,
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
    const renewalDue = Date.parse(base.descriptor.expiresAt) - Date.parse(now())
      <= WORKSHOP_REGISTRY_RENEWAL_WINDOW_MILLISECONDS;
    if (!renewalDue) {
      return Object.freeze({
        initialDrain,
        action: Object.freeze({ kind: 'none', reason: 'descriptor_fresh' }),
      });
    }

    const prepared = await options.publication.prepareMaintenanceRequest({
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
    const published = await publishPreparedRequest(options.publication, prepared);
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

  return Object.freeze({ runMaintenance });
}
