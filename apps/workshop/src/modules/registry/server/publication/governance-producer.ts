import 'server-only';

import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type {
  RegistryAvailablePackageReleaseV1,
} from '@/modules/registry/domain/snapshot-index';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryPackageRestoredMutationV1,
  type RegistryPackageWithdrawnMutationV1,
  type RegistryPublisherProfileChangedMutationV1,
  type RegistryReleasePublishedPackageV1,
  type RegistryReleaseRestoredMutationV1,
  type RegistryReleaseYankedMutationV1,
} from '@/modules/registry/domain/snapshot-publication';

import type {
  PrepareRegistryPublicationRequestResult,
  RegistryPackageWithdrawalReservationRead,
  RegistryPublicationEnvironment,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
} from './persistence';

export type RegistryPackageAvailabilityTarget = Readonly<{
  sourceChangedAt: string;
  source: RegistryPackageWithdrawnMutationV1 | RegistryPackageRestoredMutationV1;
}>;

export type RegistryReleaseAvailabilityTarget = Readonly<{
  packageRecordId: string;
  sourceChangedAt: string;
  source: RegistryReleaseYankedMutationV1 | RegistryReleaseRestoredMutationV1;
}>;

export type RegistryPublisherProfileTarget = Readonly<{
  sourceChangedAt: string;
  source: RegistryPublisherProfileChangedMutationV1;
}>;

export type RegistryReleasePackageAuthorityBase = Readonly<{
  package: RegistryReleasePublishedPackageV1;
  releases: readonly RegistryAvailablePackageReleaseV1[];
  availability: 'available' | 'withdrawn';
  availabilityRevision: number;
  availabilityUpdatedAt: string;
  publisherAuthority:
    | Readonly<{ type: 'dlc'; publisher: null }>
    | Readonly<{
        type: 'mod';
        publisher: Readonly<{
          publisherId: string;
          publicProjectionRevision: number;
          publicProjectionChangedAt: string;
        }>;
      }>;
}>;

export interface RegistryAvailabilityAuthorityPersistence<Transaction> {
  lockPackageWithdrawalReservation(
    transaction: Transaction,
    input: Readonly<{
      packageRecordId: string;
      environment: RegistryPublicationEnvironment;
      trustDomain: RegistryPublicationEnvironment;
    }>,
  ): Promise<RegistryPackageWithdrawalReservationRead>;
  readCurrentPackageAvailabilityTarget(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<RegistryPackageAvailabilityTarget>;
  readCurrentReleasePackageAuthorityBase(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<RegistryReleasePackageAuthorityBase>;
  readCurrentReleaseAvailabilityTarget(
    transaction: Transaction,
    input: Readonly<{ packageRecordId: string; releaseId: string }>,
  ): Promise<RegistryReleaseAvailabilityTarget>;
  /**
   * Reads one current public profile after locking that profile and every
   * published package it owns. A profile with no Registry history is local
   * identity state and deliberately has no publication target.
   */
  readCurrentPublisherProfileTarget(
    transaction: Transaction,
    publisherId: string,
  ): Promise<RegistryPublisherProfileTarget | null>;
}

export type RegistryAvailabilityPreparedRequest = Readonly<{
  requestId: string;
  kind:
    | 'package_withdrawn'
    | 'package_restored'
    | 'release_yanked'
    | 'release_restored'
    | 'publisher_profile_changed';
  status: 'pending' | 'running' | 'succeeded';
}>;

export type RegistryPublisherProfilePreparation =
  | RegistryAvailabilityPreparedRequest
  | Readonly<{ status: 'not_applicable' }>;

export interface RegistryAvailabilityGovernanceProducer<Transaction> {
  lockPackageWithdrawalReservation(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<RegistryPackageWithdrawalReservationRead>;
  prepareCurrentPackageAvailability(
    transaction: Transaction,
    packageRecordId: string,
  ): Promise<RegistryAvailabilityPreparedRequest>;
  prepareCurrentReleaseAvailability(
    transaction: Transaction,
    input: Readonly<{ packageRecordId: string; releaseId: string }>,
  ): Promise<RegistryAvailabilityPreparedRequest>;
  prepareCurrentPublisherProfile(
    transaction: Transaction,
    publisherId: string,
  ): Promise<RegistryPublisherProfilePreparation>;
}

export class RegistryAvailabilityGovernanceError extends Error {
  readonly code = 'REGISTRY_AVAILABILITY_GOVERNANCE_FAILED' as const;

  constructor(
    readonly reason:
      | 'request_diverged'
      | 'request_failed_permanently'
      | 'retry_lineage_invalid',
    options?: ErrorOptions,
  ) {
    super(`Registry availability governance failed: ${reason}`, options);
    this.name = 'RegistryAvailabilityGovernanceError';
  }
}

export type RegistryAvailabilityGovernanceIdGenerator = () => string;

type AvailabilityTarget = RegistryPackageAvailabilityTarget
  | RegistryReleaseAvailabilityTarget
  | RegistryPublisherProfileTarget;

function sourceHash(sourceEnvelope: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(sourceEnvelope), 'utf8')
    .digest('hex');
}

function exactCanonical(left: unknown, right: unknown): boolean {
  return requireCanonicalJson(left) === requireCanonicalJson(right);
}

function targetPrefix(target: AvailabilityTarget, hash: string): string {
  if (
    target.source.kind === 'package_withdrawn'
    || target.source.kind === 'package_restored'
  ) {
    return [
      'availability:package',
      target.source.packageRecordId,
      `revision:${target.source.availabilityRevision}`,
      `target:${hash}`,
    ].join(':');
  }
  if (target.source.kind === 'publisher_profile_changed') {
    return [
      'availability:publisher-profile',
      target.source.publisherId,
      `revision:${target.source.publicProjectionRevision}`,
      `target:${hash}`,
    ].join(':');
  }
  return [
    'availability:release',
    target.source.releaseId,
    `revision:${target.source.availabilityRevision}`,
    `target:${hash}`,
  ].join(':');
}

function assertExactExisting(
  existing: RegistryPublicationRequestRead,
  target: AvailabilityTarget,
  sourceEnvelope: unknown,
): void {
  const expectedPackageRecordId = 'packageRecordId' in target
    ? target.packageRecordId
    : 'packageRecordId' in target.source
      ? target.source.packageRecordId
      : null;
  if (
    existing.kind !== target.source.kind
    || existing.packageRecordId !== expectedPackageRecordId
    || existing.sourceChangedAt !== target.sourceChangedAt
    || !exactCanonical(existing.sourceEnvelope, sourceEnvelope)
  ) {
    throw new RegistryAvailabilityGovernanceError('request_diverged');
  }
}

function nextRetryIncarnation(
  request: RegistryPublicationRequestRead,
  visited: Set<string>,
): string {
  if (request.status !== 'failed' || request.failure === null) {
    throw new RegistryAvailabilityGovernanceError('retry_lineage_invalid');
  }
  if (!request.failure.data.retryable) {
    throw new RegistryAvailabilityGovernanceError(
      'request_failed_permanently',
    );
  }
  if (visited.has(request.requestId)) {
    throw new RegistryAvailabilityGovernanceError('retry_lineage_invalid');
  }
  visited.add(request.requestId);
  return request.requestId;
}

function preparedResult(
  result: PrepareRegistryPublicationRequestResult,
): RegistryAvailabilityPreparedRequest {
  if (result.request.status === 'failed') {
    throw new RegistryAvailabilityGovernanceError('retry_lineage_invalid');
  }
  return Object.freeze({
    requestId: result.request.requestId,
    kind: result.request.kind as RegistryAvailabilityPreparedRequest['kind'],
    status: result.request.status,
  });
}

export function createRegistryAvailabilityGovernanceProducer<Transaction>(
  input: Readonly<{
    environment: RegistryPublicationEnvironment;
    authority: RegistryAvailabilityAuthorityPersistence<Transaction>;
    publication: RegistryPublicationPersistence<Transaction>;
    generateId: RegistryAvailabilityGovernanceIdGenerator;
  }>,
): RegistryAvailabilityGovernanceProducer<Transaction> {
  async function prepareTarget(
    transaction: Transaction,
    target: AvailabilityTarget,
  ): Promise<RegistryAvailabilityPreparedRequest> {
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(target.source);
    const prefix = targetPrefix(target, sourceHash(sourceEnvelope));
    const visited = new Set<string>();
    let incarnation = 'initial';

    for (;;) {
      const idempotencyKey = `${prefix}:retry:${incarnation}`;
      const existing = await input.publication.readRequestByIdempotencyKey(
        transaction,
        { environment: input.environment, idempotencyKey },
      );
      if (existing !== null) {
        assertExactExisting(existing, target, sourceEnvelope);
        if (existing.status !== 'failed') {
          return Object.freeze({
            requestId: existing.requestId,
            kind: existing.kind as RegistryAvailabilityPreparedRequest['kind'],
            status: existing.status,
          });
        }
        incarnation = nextRetryIncarnation(existing, visited);
        continue;
      }

      const packageRecordId = 'packageRecordId' in target
        ? target.packageRecordId
        : 'packageRecordId' in target.source
          ? target.source.packageRecordId
          : null;
      const prepared = await input.publication.prepareRequest(transaction, {
        requestId: input.generateId(),
        environment: input.environment,
        trustDomain: input.environment,
        idempotencyKey,
        sourceChangedAt: target.sourceChangedAt,
        sourceEnvelope,
        packageRecordId,
      });
      if (prepared.request.status === 'failed') {
        assertExactExisting(prepared.request, target, sourceEnvelope);
        incarnation = nextRetryIncarnation(prepared.request, visited);
        continue;
      }
      return preparedResult(prepared);
    }
  }

  return Object.freeze({
    lockPackageWithdrawalReservation(
      transaction: Transaction,
      packageRecordId: string,
    ) {
      return input.authority.lockPackageWithdrawalReservation(transaction, {
        packageRecordId,
        environment: input.environment,
        trustDomain: input.environment,
      });
    },

    async prepareCurrentPackageAvailability(
      transaction: Transaction,
      packageRecordId: string,
    ) {
      return prepareTarget(
        transaction,
        await input.authority.readCurrentPackageAvailabilityTarget(
          transaction,
          packageRecordId,
        ),
      );
    },

    async prepareCurrentReleaseAvailability(
      transaction: Transaction,
      targetInput: Readonly<{ packageRecordId: string; releaseId: string }>,
    ) {
      return prepareTarget(
        transaction,
        await input.authority.readCurrentReleaseAvailabilityTarget(
          transaction,
          targetInput,
        ),
      );
    },

    async prepareCurrentPublisherProfile(
      transaction: Transaction,
      publisherId: string,
    ) {
      const target = await input.authority.readCurrentPublisherProfileTarget(
        transaction,
        publisherId,
      );
      return target === null
        ? Object.freeze({ status: 'not_applicable' as const })
        : prepareTarget(transaction, target);
    },
  });
}
