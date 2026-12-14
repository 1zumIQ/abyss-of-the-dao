import 'server-only';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';

import type {
  RegistryAvailablePackageReleaseV6,
} from '@daoyuan/domain/registry/snapshot';
import {
  registrySnapshotPublicationSourceCodec,
  type RegistryPackageRestoredMutationV5,
  type RegistryPackageWithdrawnMutationV2,
  type RegistryPublisherProfileChangedMutationV2,
  type RegistryReleasePublishedPackageV2,
  type RegistryReleaseRestoredMutationV1,
  type RegistryReleaseYankedMutationV1,
} from '@daoyuan/registry/domain/snapshot-publication';

import type {
  PrepareRegistryPublicationRequestResult,
  RegistryPackageWithdrawalReservationRead,
  RegistryPublicationEnvironment,
  RegistryPublicationPersistence,
  RegistryPublicationRequestRead,
} from './persistence';
import { canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export type RegistryPackageAvailabilityTarget = Readonly<{
  sourceChangedAt: string;
  source: RegistryPackageWithdrawnMutationV2 | RegistryPackageRestoredMutationV5;
}>;

export type RegistryReleaseAvailabilityTarget = Readonly<{
  packageRecordId: string;
  sourceChangedAt: string;
  source: RegistryReleaseYankedMutationV1 | RegistryReleaseRestoredMutationV1;
}>;

export type RegistryPublisherProfileTarget = Readonly<{
  sourceChangedAt: string;
  source: RegistryPublisherProfileChangedMutationV2;
}>;

export type RegistryReleasePackageAuthorityBase = Readonly<{
  package: RegistryReleasePublishedPackageV2;
  releases: readonly RegistryAvailablePackageReleaseV6[];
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

type RegistryAvailabilityPreparedRequest = Readonly<{
  requestId: string;
  kind:
    | 'package_withdrawn'
    | 'package_restored'
    | 'release_yanked'
    | 'release_restored'
    | 'publisher_profile_changed';
  status: 'pending' | 'running' | 'succeeded';
}>;

type RegistryPublisherProfilePreparation =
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

type RegistryAvailabilityGovernanceIdGenerator = () => string;

type AvailabilityTarget = RegistryPackageAvailabilityTarget
  | RegistryReleaseAvailabilityTarget
  | RegistryPublisherProfileTarget;

function sourceHash(sourceEnvelope: unknown): string {
  return canonicalJsonSha256(sourceEnvelope);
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
  const prepareTarget = Effect.fn('registry.publication.prepare-target')(function* (
    transaction: Transaction,
    target: AvailabilityTarget,
  ): Effect.fn.Return<RegistryAvailabilityPreparedRequest, unknown> {
    const sourceEnvelope = registrySnapshotPublicationSourceCodec.encode(target.source);
    const prefix = targetPrefix(target, sourceHash(sourceEnvelope));
    const visited = new Set<string>();
    let incarnation = 'initial';

    for (;;) {
      const idempotencyKey = `${prefix}:retry:${incarnation}`;
      const existing = yield* awaitPort(input.publication.readRequestByIdempotencyKey(
        transaction,
        { environment: input.environment, idempotencyKey },
      ));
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
      const prepared = yield* awaitPort(input.publication.prepareRequest(transaction, {
        requestId: input.generateId(),
        environment: input.environment,
        trustDomain: input.environment,
        idempotencyKey,
        sourceChangedAt: target.sourceChangedAt,
        sourceEnvelope,
        packageRecordId,
      }));
      if (prepared.request.status === 'failed') {
        assertExactExisting(prepared.request, target, sourceEnvelope);
        incarnation = nextRetryIncarnation(prepared.request, visited);
        continue;
      }
      return preparedResult(prepared);
    }
  });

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

    prepareCurrentPackageAvailability(
      transaction: Transaction,
      packageRecordId: string,
    ) {
      return runPromise(Effect.gen(function* () {
        return yield* prepareTarget(
          transaction,
          (yield* awaitPort(input.authority.readCurrentPackageAvailabilityTarget(
            transaction,
            packageRecordId,
          ))),
        );
      }));
    },

    prepareCurrentReleaseAvailability(
      transaction: Transaction,
      targetInput: Readonly<{ packageRecordId: string; releaseId: string }>,
    ) {
      return runPromise(Effect.gen(function* () {
        return yield* prepareTarget(
          transaction,
          (yield* awaitPort(input.authority.readCurrentReleaseAvailabilityTarget(
            transaction,
            targetInput,
          ))),
        );
      }));
    },

    prepareCurrentPublisherProfile(
      transaction: Transaction,
      publisherId: string,
    ) {
      return runPromise(Effect.gen(function* () {
        const target = yield* awaitPort(input.authority.readCurrentPublisherProfileTarget(
          transaction,
          publisherId,
        ));
        return target === null
          ? Object.freeze({ status: 'not_applicable' as const })
          : yield* prepareTarget(transaction, target);
      }));
    },
  });
}
