import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import 'server-only';


import {
  registrySnapshotPublicationSourceCodec,
  type RegistryPackageRestoredMutationV5,
  type RegistryPackageWithdrawnMutationV2,
  type RegistryPublisherProfileChangedMutationV2,
  type RegistryReleaseRestoredMutationV1,
  type RegistryReleaseYankedMutationV1,
} from '@daoyuan/registry/domain/snapshot-publication';

import type {
  RegistryPackageWithdrawalReservationRead,
  RegistryReleasePackageAuthorityBase,
  RegistryPublicationEnvironment,
  RegistryPublicationPersistence,
} from './persistence';
import { prepareRetryableRequest, type RegistryPreparedRequest } from './request-preparation';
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

export interface RegistryAvailabilityAuthorityPersistence<Transaction> {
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

type RegistryAvailabilityPreparedRequest = RegistryPreparedRequest<AvailabilityTarget['source']['kind']>;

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
    const packageRecordId = 'packageRecordId' in target
      ? target.packageRecordId
      : 'packageRecordId' in target.source
        ? target.source.packageRecordId
        : null;
    return yield* prepareRetryableRequest(transaction, {
      persistence: input.publication,
      generateId: input.generateId,
      kind: target.source.kind,
      targetPrefix: targetPrefix(target, canonicalJsonSha256(sourceEnvelope)),
      input: {
        environment: input.environment,
        trustDomain: input.environment,
        sourceChangedAt: target.sourceChangedAt,
        sourceEnvelope,
        packageRecordId,
      },
      assertSameTarget: (existing) => {
        if (
          existing.kind !== target.source.kind
          || existing.packageRecordId !== packageRecordId
          || existing.sourceChangedAt !== target.sourceChangedAt
          || !canonicalJsonEquals(existing.sourceEnvelope, sourceEnvelope)
        ) {
          throw new RegistryAvailabilityGovernanceError('request_diverged');
        }
      },
      permanentFailure: () => new RegistryAvailabilityGovernanceError('request_failed_permanently'),
      invalidLineage: () => new RegistryAvailabilityGovernanceError('retry_lineage_invalid'),
    });
  });

  return Object.freeze({
    lockPackageWithdrawalReservation(
      transaction: Transaction,
      packageRecordId: string,
    ) {
      return input.publication.lockPackageWithdrawalReservation(transaction, {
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
